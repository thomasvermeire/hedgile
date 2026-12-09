/**
 * Teaching from a draft: the values the person changed by hand compared with what the document reading gave,
 * each with a proposed rule (`proposeRuleFromEdit`). Nothing is saved here; the person confirms the wording
 * of each rule they want, then `addReadingRule` stores it with the draft as its source.
 */
import type { DraftFields } from '../laimon/kinds.js';
import { extractionKinds } from '../laimon/kinds.js';
import type { Tenant } from '../tenancy/tenant.js';
import { proposeRuleFromEdit, ruleKindIds, type RuleOffer } from './rules.js';

/**
 * The hand edits of a draft that differ from its latest reading, as rule offers. A field that already has
 * a rule taught from this draft (its text starts with the field's label and a colon) is not offered again.
 */
export async function ruleOffersFor(tenant: Tenant, draftId: string): Promise<RuleOffer[]> {
  const draft = await tenant.db.first<{ kind: string; fields: DraftFields }>(
    'SELECT kind, fields FROM extraction_drafts WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, draftId]
  );
  // Rules exist for the document kinds only (not for a company).
  if (!draft || !ruleKindIds.includes(draft.kind)) return [];
  const labels = extractionKinds[draft.kind]?.fields ?? {};
  const latest = await tenant.db.first<{ fields: DraftFields }>(
    `SELECT fields FROM draft_readings WHERE organisation_id = $1 AND draft_id = $2
      ORDER BY version DESC LIMIT 1`,
    [tenant.organisationId, draftId]
  );
  if (!latest) return [];
  const taught = await tenant.db.query<{ instruction: string }>(
    'SELECT instruction FROM reading_rules WHERE organisation_id = $1 AND source_draft_id = $2',
    [tenant.organisationId, draftId]
  );
  const offers: RuleOffer[] = [];
  for (const [field, edited] of Object.entries(draft.fields)) {
    if (edited.edited !== true) continue;
    const label = labels[field];
    if (!label) continue;
    const from = latest.fields[field]?.value ?? null;
    const to = edited.value ?? null;
    if (from === to) continue;
    const proposal = proposeRuleFromEdit(label, from, to);
    const prefix = proposal.slice(0, proposal.indexOf(':') + 1).toLowerCase();
    if (taught.some((t) => t.instruction.toLowerCase().startsWith(prefix))) continue;
    offers.push({ field, label, from, to, proposal });
  }
  return offers;
}
