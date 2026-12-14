/**
 * The rejection-limit warning of a lot and the buyer's reject / accept decision (story 6b1e8e1a).
 *
 * The warning itself is the penalty engine's (`SourcePenalty.rejectionWarning`, on the applied stage: final
 * once an FA analysis exists, else provisional). This file reads it for one lot and records a decision:
 * one batch with the decision (replacing an earlier one), provenance of the extra costs and the audit row
 * `penalty.rejection_decided` (decision, user, date, note, extra costs, the rows above their limit and the
 * previous decision). Then the value snapshot (event quality update), which re-reads the penalties and
 * audits the recalculation as `penalty.recalculated` in its own batch. Any member may decide: it is a
 * commercial decision recorded under their own name, like every other process write.
 */
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getLot } from '../deliveries/deliveries.server.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { getContractSummary } from './contracts.server.js';
import { FieldInputError } from './input-error.js';
import { readContractPenalty } from './penalty-engine.server.js';
import { rejectionDecisionInput, type LotPenalty } from './rejection.js';

export const REJECTION_DECIDED = 'penalty.rejection_decided';

/** A decision that cannot be recorded (no warning, closed contract, strategic lot ...): a 400 on `field`. */
export class RejectionInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'RejectionInputError';
  }
}

/** The penalty, warning and decision of one lot; null when its contract has no schedule (or not this organisation's). */
export async function getLotPenalty(tenant: Tenant, lotId: string): Promise<LotPenalty | null> {
  const lot = await tenant.db.first<{ contractId: string }>(
    'SELECT contract_id AS "contractId" FROM lots WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, lotId]
  );
  if (!lot) return null;
  const result = await readContractPenalty(tenant, lot.contractId);
  const source = result?.sources.find((s) => s.kind === 'lot' && s.id === lotId);
  return result && source
    ? { contractId: result.contractId, currency: result.currency, source }
    : null;
}

/**
 * Record the buyer's decision on a lot whose applied assay is above a rejection limit. Refused when the lot
 * is not this organisation's, its contract is closed, nothing is above a rejection limit (and there is no
 * earlier decision to change), or (reject) the lot is part of a strategic build-up.
 */
export async function recordRejectionDecision(
  tenant: Tenant,
  lotId: string,
  rawInput: unknown
): Promise<void> {
  const input = rejectionDecisionInput.parse(rawInput ?? {});
  const postingDate = postingDateSchema({ testMode: await getTestMode(tenant) }).parse(
    input.postingDate
  );
  const lot = await getLot(tenant, lotId);
  if (!lot) throw new RejectionInputError('lotId', 'Choose one of your lots');
  const contract = await getContractSummary(tenant, lot.contractId);
  if (!contract) throw new RejectionInputError('lotId', 'Choose one of your lots');
  if (contract.status !== 'open') {
    throw new RejectionInputError('decision', 'The contract is closed');
  }
  const penalty = await readContractPenalty(tenant, lot.contractId);
  const source = penalty?.sources.find((s) => s.kind === 'lot' && s.id === lot.id);
  if (!penalty || !source || (!source.rejectionWarning && !source.decision)) {
    throw new RejectionInputError(
      'decision',
      'No assay of this lot is above a rejection limit, so there is nothing to decide'
    );
  }
  if (input.decision === 'reject') {
    const built = await tenant.db.first(
      'SELECT id FROM strategic_build_lots WHERE organisation_id = $1 AND lot_id = $2 LIMIT 1',
      [tenant.organisationId, lot.id]
    );
    if (built) {
      throw new RejectionInputError(
        'decision',
        'This lot is in a strategic build-up and cannot be rejected'
      );
    }
  }
  const extraCosts = input.decision === 'accept' ? input.extraCosts : null;
  const statements: Statement[] = [
    sql(
      `INSERT INTO lot_rejection_decisions
         (id, organisation_id, contract_id, lot_id, decision, extra_costs, currency, note, decided_by, posting_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (lot_id) DO UPDATE SET decision = EXCLUDED.decision, extra_costs = EXCLUDED.extra_costs,
         currency = EXCLUDED.currency, note = EXCLUDED.note, decided_by = EXCLUDED.decided_by,
         posting_date = EXCLUDED.posting_date, system_date = now_iso()`,
      newId('lrd'),
      tenant.organisationId,
      lot.contractId,
      lot.id,
      input.decision,
      extraCosts,
      penalty.currency,
      input.note,
      tenant.userId,
      postingDate
    ),
  ];
  if (extraCosts !== null) {
    statements.push(
      provenanceStatement(tenant, {
        objectType: 'lot',
        objectId: lot.id,
        field: 'rejection:extraCosts',
        value: extraCosts,
        trigger: 'manual',
        mode: 'manual',
      })
    );
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: REJECTION_DECIDED,
      objectType: 'lot',
      objectId: lot.id,
      details: {
        contractId: lot.contractId,
        lotNumber: lot.number,
        decision: input.decision,
        extraCosts,
        currency: penalty.currency,
        note: input.note,
        postingDate,
        warning: source.rejectionWarning,
        previous: source.decision
          ? {
              decision: source.decision.decision,
              extraCosts: source.decision.extraCosts,
              note: source.decision.note,
              decidedBy: source.decision.decidedBy,
              postingDate: source.decision.postingDate,
            }
          : null,
      },
    })
  );
  await tenant.db.batch(statements);
  // the contract value moves (a rejected lot leaves it, extra costs are deducted); never fails the decision
  await snapshotAfter(tenant, lot.contractId, {
    event: 'quality_update',
    objectType: 'lot',
    objectId: lot.id,
    eventDate: postingDate,
    detail: `lot ${lot.number} ${input.decision === 'reject' ? 'rejected' : 'accepted with extended penalty'}`,
  });
}
