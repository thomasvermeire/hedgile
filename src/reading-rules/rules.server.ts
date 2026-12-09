/**
 * Reading rules: store, list, add, edit and turn off (organisation-scoped, audited in the write's batch).
 *
 * Who may do what: adding a rule from a draft (`sourceDraftId`: the Teach me box, "turn my edits into
 * rules") is open to every member, because anyone who confirms a draft sees where the reading went wrong;
 * adding a rule without a draft, editing and turning rules off are admin only, like every Settings write.
 */
import { FieldInputError } from '../contracts/input-error.js';
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { DraftFields } from '../laimon/kinds.js';
import { matchPartner } from '../laimon/partner-match.server.js';
import { referencesFromDraft } from '../linking/draft-references.js';
import { pickPartner } from '../partners/partners.server.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import {
  readingRuleInput,
  readingRulePatch,
  type ReadingRule,
  type ReadingRuleInput,
  type ReadingRulePatch,
} from './rules.js';

const COLUMNS = `r.id, r.kind, r.partner_id AS "partnerId", p.name AS "partnerName", r.instruction,
  r.example, r.active, r.created_by AS "authorId", COALESCE(u.name, u.email) AS author,
  r.source_draft_id AS "sourceDraftId", r.created_at AS "createdAt", r.updated_at AS "updatedAt"`;

const FROM = `reading_rules r
  LEFT JOIN business_partners p ON p.id = r.partner_id AND p.organisation_id = r.organisation_id
  LEFT JOIN users u ON u.id = r.created_by`;

export interface RuleFilter {
  kind?: string;
  /** Only the rules that apply to this vendor: its own and the ones for every vendor. */
  vendorId?: string;
  active?: boolean;
}

/** The organisation's rules, oldest first (the order they were taught in). */
export async function listReadingRules(
  tenant: Tenant,
  filter: RuleFilter = {}
): Promise<ReadingRule[]> {
  const params: unknown[] = [tenant.organisationId];
  const where = ['r.organisation_id = $1'];
  if (filter.kind) {
    params.push(filter.kind);
    where.push(`r.kind = $${params.length}`);
  }
  if (filter.vendorId) {
    params.push(filter.vendorId);
    where.push(`(r.partner_id IS NULL OR r.partner_id = $${params.length})`);
  }
  if (filter.active !== undefined) {
    params.push(filter.active);
    where.push(`r.active = $${params.length}`);
  }
  return tenant.db.query<ReadingRule>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE ${where.join(' AND ')} ORDER BY r.created_at, r.id`,
    params
  );
}

export async function getReadingRule(tenant: Tenant, id: string): Promise<ReadingRule | null> {
  return tenant.db.first<ReadingRule>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE r.organisation_id = $1 AND r.id = $2`,
    [tenant.organisationId, id]
  );
}

/** Every active rule of a kind (what Claude is shown, vendor rules with their vendor). */
export function activeRulesOfKind(tenant: Tenant, kind: string): Promise<ReadingRule[]> {
  return listReadingRules(tenant, { kind, active: true });
}

/** The active rules that apply to one document: those for every vendor and those for its vendor. */
export async function activeRulesFor(
  tenant: Tenant,
  kind: string,
  vendorId: string | null
): Promise<ReadingRule[]> {
  return vendorId
    ? listReadingRules(tenant, { kind, vendorId, active: true })
    : (await activeRulesOfKind(tenant, kind)).filter((r) => r.partnerId === null);
}

/** The vendor a draft is about, when its vendor or seller name is one single vendor of master data. */
export async function draftVendor(
  tenant: Tenant,
  kind: string,
  fields: DraftFields
): Promise<{ id: string; name: string } | null> {
  const name = referencesFromDraft(kind, fields)?.partnerName;
  if (!name) return null;
  const match = await matchPartner(tenant, 'vendor', { name });
  return match.status === 'matched' ? { id: match.partner.id, name: match.partner.name } : null;
}

/** The rules named by id (any state), for showing "Rule: <text>" next to a value. */
export async function rulesById(
  tenant: Tenant,
  ids: readonly string[]
): Promise<Record<string, ReadingRule>> {
  if (ids.length === 0) return {};
  const rows = await tenant.db.query<ReadingRule>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE r.organisation_id = $1 AND r.id = ANY($2::text[])`,
    [tenant.organisationId, [...ids]]
  );
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}

async function requireVendor(tenant: Tenant, partnerId: string): Promise<void> {
  if (!(await pickPartner(tenant, partnerId, 'vendor'))) {
    throw new FieldInputError('partnerId', 'Choose one of your vendors');
  }
}

/** Add a rule. See the module comment for who may. */
export async function addReadingRule(tenant: Tenant, raw: ReadingRuleInput): Promise<ReadingRule> {
  const input = readingRuleInput.parse(raw);
  if (input.sourceDraftId) {
    const draft = await tenant.db.first<{ kind: string }>(
      'SELECT kind FROM extraction_drafts WHERE organisation_id = $1 AND id = $2',
      [tenant.organisationId, input.sourceDraftId]
    );
    if (!draft) throw new FieldInputError('sourceDraftId', 'There is no such draft');
    if (draft.kind !== input.kind) {
      throw new FieldInputError('kind', `That draft is a ${draft.kind} draft, not ${input.kind}`);
    }
  } else {
    requireAdmin(tenant);
  }
  if (input.partnerId) await requireVendor(tenant, input.partnerId);
  const twin = await tenant.db.first<{ id: string }>(
    `SELECT id FROM reading_rules
      WHERE organisation_id = $1 AND kind = $2 AND active
        AND partner_id IS NOT DISTINCT FROM $3 AND lower(instruction) = lower($4)`,
    [tenant.organisationId, input.kind, input.partnerId, input.instruction]
  );
  if (twin) throw new FieldInputError('instruction', 'This rule already exists');

  const id = newId('rul');
  await tenant.db.batch([
    sql(
      `INSERT INTO reading_rules (id, organisation_id, kind, partner_id, instruction, example, created_by, source_draft_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      id,
      tenant.organisationId,
      input.kind,
      input.partnerId,
      input.instruction,
      input.example,
      tenant.userId,
      input.sourceDraftId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'reading_rule.added',
      objectType: 'reading_rule',
      objectId: id,
      details: {
        kind: input.kind,
        partnerId: input.partnerId,
        instruction: input.instruction,
        sourceDraftId: input.sourceDraftId,
      },
    }),
  ]);
  const added = await getReadingRule(tenant, id);
  if (!added) throw new Error('The rule was not saved');
  return added;
}

/** Edit a rule's wording, example or vendor, or turn it on or off. Admin only; null when there is no such rule. */
export async function updateReadingRule(
  tenant: Tenant,
  id: string,
  raw: ReadingRulePatch
): Promise<ReadingRule | null> {
  requireAdmin(tenant);
  const patch = readingRulePatch.parse(raw);
  const current = await getReadingRule(tenant, id);
  if (!current) return null;
  if (patch.partnerId) await requireVendor(tenant, patch.partnerId);
  const next = {
    instruction: patch.instruction ?? current.instruction,
    example: patch.example !== undefined ? patch.example : current.example,
    partnerId: patch.partnerId !== undefined ? patch.partnerId : current.partnerId,
    active: patch.active ?? current.active,
  };
  const changed = {
    wording:
      next.instruction !== current.instruction ||
      next.example !== current.example ||
      next.partnerId !== current.partnerId,
    active: next.active !== current.active,
  };
  if (!changed.wording && !changed.active) return current;
  const action =
    changed.wording || !changed.active
      ? 'reading_rule.edited'
      : next.active
        ? 'reading_rule.turned_on'
        : 'reading_rule.turned_off';
  await tenant.db.batch([
    sql(
      `UPDATE reading_rules
          SET instruction = $1, example = $2, partner_id = $3, active = $4, updated_by = $5, updated_at = now_iso()
        WHERE organisation_id = $6 AND id = $7`,
      next.instruction,
      next.example,
      next.partnerId,
      next.active,
      tenant.userId,
      tenant.organisationId,
      id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action,
      objectType: 'reading_rule',
      objectId: id,
      details: {
        kind: current.kind,
        previous: {
          instruction: current.instruction,
          example: current.example,
          partnerId: current.partnerId,
          active: current.active,
        },
        ...next,
      },
    }),
  ]);
  return getReadingRule(tenant, id);
}
