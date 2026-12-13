import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { RuleSnapshot } from '../reading-rules/rules.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { DraftFields } from './kinds.js';
import { invoiceWeightProblems } from './invoice-draft-weights.js';
import { extractionKinds } from './kinds.js';
import {
  compareReadings,
  type Comparison,
  type ReadingInfo,
  type ReadingSource,
} from './readings.js';

/** The person asks for something the draft's readings do not allow (unknown field, nothing to accept). */
export class ReadingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReadingError';
  }
}

/**
 * The statement that stores a reading as the next version of the draft (to put in the same batch as the
 * draft's own write). The version is worked out by the database, so two readings never share one.
 */
export function readingStatement(
  tenant: Tenant,
  reading: {
    draftId: string;
    source: ReadingSource;
    model: string | null;
    kind: string;
    fields: DraftFields;
    previousFields: DraftFields | null;
    applied: string[];
    /** The reading rules that were active when the document was read. */
    rules: RuleSnapshot[];
  }
): Statement {
  return sql(
    `INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, model, kind, fields, previous_fields, applied, rules)
     SELECT $1, $2, $3, COALESCE(MAX(version), 0) + 1, $4, $5, $6, $7, $8, $9, $10, $11
       FROM draft_readings WHERE organisation_id = $2 AND draft_id = $3`,
    newId('drr'),
    tenant.organisationId,
    reading.draftId,
    reading.source,
    tenant.userId,
    reading.model,
    reading.kind,
    JSON.stringify(reading.fields),
    reading.previousFields ? JSON.stringify(reading.previousFields) : null,
    JSON.stringify(reading.applied),
    JSON.stringify(reading.rules)
  );
}

/** Every reading of a draft, oldest first, with who made it. */
export async function listReadings(tenant: Tenant, draftId: string): Promise<ReadingInfo[]> {
  return tenant.db.query<ReadingInfo>(
    `SELECT r.version, r.source, r.user_id AS "userId", COALESCE(u.name, u.email) AS "readBy",
            r.model, r.created_at AS "createdAt", r.rules
       FROM draft_readings r LEFT JOIN users u ON u.id = r.user_id
      WHERE r.organisation_id = $1 AND r.draft_id = $2
      ORDER BY r.version`,
    [tenant.organisationId, draftId]
  );
}

interface LatestReading {
  version: number;
  fields: DraftFields;
  previousFields: DraftFields | null;
  applied: string[];
}

async function latestReading(tenant: Tenant, draftId: string): Promise<LatestReading | null> {
  return tenant.db.first<LatestReading>(
    `SELECT version, fields, previous_fields AS "previousFields", applied
       FROM draft_readings WHERE organisation_id = $1 AND draft_id = $2
      ORDER BY version DESC LIMIT 1`,
    [tenant.organisationId, draftId]
  );
}

/** Old against new for every field the latest reading changed; null while the draft has one reading only. */
export async function getComparison(tenant: Tenant, draftId: string): Promise<Comparison | null> {
  const latest = await latestReading(tenant, draftId);
  if (!latest?.previousFields) return null;
  return {
    version: latest.version,
    changes: compareReadings(latest.previousFields, latest.fields, latest.applied),
  };
}

/**
 * The person accepts the new value of changed fields (`'all'`: every one not applied yet). The value goes
 * into the draft as it was read, no longer hand-edited, and the audit trail says which fields.
 */
export async function acceptReadingFields(
  tenant: Tenant,
  draftId: string,
  which: string[] | 'all'
): Promise<string[]> {
  const draft = await tenant.db.first<{ kind: string; fields: DraftFields }>(
    `SELECT kind, fields FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, draftId]
  );
  if (!draft) throw new ReadingError('This draft was already confirmed or discarded');
  const latest = await latestReading(tenant, draftId);
  if (!latest?.previousFields) throw new ReadingError('This draft has no new reading to accept');
  const changes = compareReadings(latest.previousFields, latest.fields, latest.applied);
  const pending = changes.filter((c) => !c.applied).map((c) => c.field);
  const names = which === 'all' ? pending : which;
  const unknown = names.filter((n) => !pending.includes(n));
  if (unknown.length > 0) {
    throw new ReadingError(`There is no new value to accept for: ${unknown.join(', ')}`);
  }
  if (names.length === 0) return [];
  const fields: DraftFields = { ...draft.fields };
  for (const name of names) {
    const read = latest.fields[name];
    if (read) {
      fields[name] = {
        value: read.value,
        confidence: read.confidence,
        evidence: read.evidence,
        ...(read.ruleId ? { ruleId: read.ruleId } : {}),
      };
    }
  }
  await tenant.db.batch([
    sql(
      `UPDATE extraction_drafts SET fields = $1
        WHERE organisation_id = $2 AND id = $3 AND status = 'draft'`,
      JSON.stringify(fields),
      tenant.organisationId,
      draftId
    ),
    sql(
      `UPDATE draft_readings SET applied = $1
        WHERE organisation_id = $2 AND draft_id = $3 AND version = $4`,
      JSON.stringify([...latest.applied, ...names]),
      tenant.organisationId,
      draftId,
      latest.version
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.reading_accepted',
      objectType: 'extraction_draft',
      objectId: draftId,
      details: {
        version: latest.version,
        fields: names,
        values: Object.fromEntries(names.map((n) => [n, latest.fields[n]?.value ?? null])),
      },
    }),
  ]);
  return names;
}

/**
 * The person corrects values on the draft by hand. Each changed field is marked `edited`, so a later
 * reading cannot overwrite it unless the person accepts the new value. Returns the names that changed.
 */
export async function editDraftFields(
  tenant: Tenant,
  draftId: string,
  values: Record<string, string | null>
): Promise<string[]> {
  const draft = await tenant.db.first<{ kind: string; fields: DraftFields }>(
    `SELECT kind, fields FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, draftId]
  );
  if (!draft) throw new ReadingError('This draft was already confirmed or discarded');
  const names = Object.keys(extractionKinds[draft.kind]?.fields ?? {});
  const unknown = Object.keys(values).filter((n) => !names.includes(n));
  if (unknown.length > 0) throw new ReadingError(`Unknown field: ${unknown.join(', ')}`);
  if (draft.kind === 'provisional_invoice' || draft.kind === 'final_invoice') {
    const merged = (name: string) =>
      name in values ? values[name] : (draft.fields[name]?.value ?? null);
    const problems = invoiceWeightProblems(merged).filter((m) =>
      Object.keys(values).some((n) => m.startsWith(`${n}:`))
    );
    if (problems.length > 0) throw new ReadingError(problems.join('\n'));
  }
  const fields: DraftFields = { ...draft.fields };
  const changed: Record<string, { from: string | null; to: string | null }> = {};
  for (const [name, raw] of Object.entries(values)) {
    const to = raw?.trim() ? raw.trim() : null;
    const current = fields[name];
    const from = current?.value ?? null;
    if (to === from) continue;
    fields[name] = {
      value: to,
      confidence: current?.confidence ?? 0,
      evidence: current?.evidence ?? null,
      edited: true,
    };
    changed[name] = { from, to };
  }
  const changedNames = Object.keys(changed);
  if (changedNames.length === 0) return [];
  await tenant.db.batch([
    sql(
      `UPDATE extraction_drafts SET fields = $1
        WHERE organisation_id = $2 AND id = $3 AND status = 'draft'`,
      JSON.stringify(fields),
      tenant.organisationId,
      draftId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.field_edited',
      objectType: 'extraction_draft',
      objectId: draftId,
      details: { fields: changed },
    }),
  ]);
  return changedNames;
}
