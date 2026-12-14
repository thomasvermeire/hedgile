/**
 * The penalty engine's reads and its audit trail (story 6b1e8e41). The calculation itself is the pure
 * `penalty-engine.ts`; this file gathers what it needs for any number of contracts in a fixed number of
 * database calls (Worker subrequest budget: never a query per lot or per contract), and records each
 * recalculation that changed a result as `penalty.recalculated` on the contract.
 *
 * When it is calculated: on read (the contract overview works it out from what it already loads, so no
 * extra call), and in the write paths that can move a penalty: after a contract save (schedule), a lot
 * create / update (weights), an analysis (assays) and a delivery's declared figures (through the value
 * snapshot hook where there is one, else `penaltiesAfter`). Those write paths audit the change with the
 * before and after figures. A valuation run uses the same reads as of its run date.
 */
import { auditStatement } from '../db/audit.js';
import type { Statement } from '../db/client.js';
import { errorMessage, reportNotice } from '../notices/notices.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Penalty } from './penalties.js';
import type { RejectionDecision } from './rejection.js';
import { rejectionDecisionJson } from './rejection-sql.server.js';
import {
  contractPenalties,
  PENALTY_STAGE_CODES,
  penaltySummary,
  type ContractPenalties,
  type PenaltyAssay,
  type PenaltySource,
} from './penalty-engine.js';

export const PENALTY_RECALCULATED = 'penalty.recalculated';

const num = (column: string, alias: string) => `trim_scale(${column})::text AS "${alias}"`;

interface PenaltyRow extends Penalty {
  contractId: string;
  contractCurrency: string;
}

interface LotRow {
  id: string;
  number: string;
  contractId: string;
  itemLineNo: number | null;
  nwwKg: string;
  ndwKg: string;
  analyses: unknown;
  rejection: unknown;
}

interface DeclaredRow {
  id: string;
  number: string;
  contractId: string;
  itemLineNo: number | null;
  nwwKg: string | null;
  ndwKg: string | null;
  stageCode: string | null;
  assays: unknown;
}

const parsed = <T>(value: unknown): T =>
  (typeof value === 'string' ? JSON.parse(value) : value) as T;

const elementsJson = (table: string, analysis: string) =>
  `(SELECT COALESCE(json_agg(json_build_object('element', e.element,
            'percentage', trim_scale(e.percentage)::text, 'basis', e.basis) ORDER BY e.sort_order), '[]'::json)
      FROM ${table} e WHERE e.organisation_id = ${analysis}.organisation_id AND e.analysis_id = ${analysis}.id)`;

/**
 * The penalty results of these contracts (only those with a schedule), as of a date when given (only lots,
 * analyses and deliveries posted on or before it count). One call when no contract has a schedule, four
 * otherwise, however many contracts and lots.
 */
export async function readContractPenalties(
  tenant: Tenant,
  contractIds: readonly string[],
  asOf: string | null = null
): Promise<ContractPenalties[]> {
  if (contractIds.length === 0) return [];
  const org = tenant.organisationId;
  const rows = await tenant.db.query<PenaltyRow>(
    `SELECT p.contract_id AS "contractId", c.currency AS "contractCurrency", p.line_no AS "lineNo",
            p.item_line_no AS "itemLineNo", p.elements, p.unit, ${num('p.free_limit', 'freeLimit')},
            ${num('p.step', 'step')}, ${num('p.rate_per_step', 'ratePerStep')}, p.currency,
            p.rate_basis AS "rateBasis", ${num('p.rejection_limit', 'rejectionLimit')},
            p.pro_rata AS "proRata", ${num('p.cap', 'cap')}
       FROM contract_penalties p
       JOIN contracts c ON c.id = p.contract_id AND c.organisation_id = p.organisation_id
      WHERE p.organisation_id = $1 AND p.contract_id = ANY($2::text[])
      ORDER BY p.contract_id, p.line_no`,
    [org, [...contractIds]]
  );
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((r) => r.contractId))];
  const [lots, declared] = await Promise.all([
    tenant.db.query<LotRow>(
      `SELECT l.id, l.number, l.contract_id AS "contractId", i.line_no AS "itemLineNo",
              ${num('l.nww_kg', 'nwwKg')}, ${num('l.ndw_kg', 'ndwKg')},
              (SELECT COALESCE(json_agg(json_build_object('id', a.id, 'stageCode', s.code,
                        'elements', ${elementsJson('analysis_elements', 'a')})), '[]'::json)
                 FROM analyses a JOIN quality_stages s ON s.id = a.stage_id
                WHERE a.organisation_id = l.organisation_id AND a.lot_id = l.id
                  AND s.code = ANY($4::text[]) AND ($3::text IS NULL OR a.posting_date <= $3)) AS analyses,
              ${rejectionDecisionJson('l', '$3::text')} AS rejection
         FROM lots l
         JOIN deliveries d ON d.id = l.delivery_id AND d.organisation_id = l.organisation_id
         JOIN call_offs o ON o.id = d.call_off_id AND o.organisation_id = l.organisation_id
         JOIN contract_items i ON i.id = o.item_id
        WHERE l.organisation_id = $1 AND l.contract_id = ANY($2::text[])
          AND ($3::text IS NULL OR l.posting_date <= $3)
        ORDER BY l.contract_id, l.number`,
      [org, ids, asOf, Object.values(PENALTY_STAGE_CODES)]
    ),
    tenant.db.query<DeclaredRow>(
      `SELECT d.id, d.number, d.contract_id AS "contractId", i.line_no AS "itemLineNo",
              ${num('d.declared_nww_kg', 'nwwKg')}, ${num('d.declared_ndw_kg', 'ndwKg')},
              s.code AS "stageCode", ${elementsJson('delivery_analysis_elements', 'da')} AS assays
         FROM deliveries d
         JOIN delivery_analyses da ON da.delivery_id = d.id AND da.organisation_id = d.organisation_id
         JOIN quality_stages s ON s.id = da.stage_id
         JOIN call_offs o ON o.id = d.call_off_id AND o.organisation_id = d.organisation_id
         JOIN contract_items i ON i.id = o.item_id
        WHERE d.organisation_id = $1 AND d.contract_id = ANY($2::text[])
          AND ($3::text IS NULL OR (d.posting_date <= $3 AND da.posting_date <= $3))
          AND NOT EXISTS (SELECT 1 FROM lots l WHERE l.organisation_id = d.organisation_id
                            AND l.delivery_id = d.id AND ($3::text IS NULL OR l.posting_date <= $3))
        ORDER BY d.contract_id, d.number`,
      [org, ids, asOf]
    ),
  ]);
  const sources: PenaltySource[] = [
    ...lots.map((l) => {
      const analyses =
        parsed<{ id: string; stageCode: string; elements: PenaltyAssay[] }[]>(l.analyses) ?? [];
      const stage = (code: string) => {
        const a = analyses.find((x) => x.stageCode === code);
        return a ? { stageCode: a.stageCode, analysisId: a.id, assays: a.elements } : null;
      };
      return {
        kind: 'lot' as const,
        id: l.id,
        number: l.number,
        contractId: l.contractId,
        itemLineNo: l.itemLineNo,
        nwwKg: l.nwwKg,
        ndwKg: l.ndwKg,
        provisional: stage(PENALTY_STAGE_CODES.provisional),
        final: stage(PENALTY_STAGE_CODES.final),
        decision: parsed<RejectionDecision | null>(l.rejection ?? null),
      };
    }),
    // a delivery whose declared analysis holds only moisture has no assay to work from (as on the overview)
    ...declared.flatMap((d) => {
      const assays = parsed<PenaltyAssay[]>(d.assays) ?? [];
      if (!assays.some((a) => a.element !== 'H2O')) return [];
      return [
        {
          kind: 'delivery' as const,
          id: d.id,
          number: d.number,
          contractId: d.contractId,
          itemLineNo: d.itemLineNo,
          nwwKg: d.nwwKg,
          ndwKg: d.ndwKg,
          provisional: { stageCode: d.stageCode, analysisId: null, assays },
          final: null,
        },
      ];
    }),
  ];
  return ids.flatMap((id) => {
    const schedule = rows.filter((r) => r.contractId === id);
    const result = contractPenalties(
      {
        id,
        currency: schedule[0]?.contractCurrency ?? '',
        penalties: schedule.map(({ contractId: _c, contractCurrency: _cc, ...p }) => p),
      },
      sources.filter((s) => s.contractId === id)
    );
    return result ? [result] : [];
  });
}

/** The penalty result of one contract now; null when it has no schedule (or is not this organisation's). */
export async function readContractPenalty(
  tenant: Tenant,
  contractId: string
): Promise<ContractPenalties | null> {
  return (await readContractPenalties(tenant, [contractId]))[0] ?? null;
}

/** JSON with sorted keys: JSONB does not keep key order, so compare on this. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The audit row of a recalculation, when it changed what the last one recorded (one read): action
 * `penalty.recalculated` on the contract, details `{ trigger, before, after }` (each the per-source
 * provisional / final / applied amounts and the totals; `after` null when the schedule was removed).
 * Nothing when the result is the same, or when there was never a schedule.
 */
export async function penaltyAuditStatements(
  tenant: Tenant,
  contractId: string,
  result: ContractPenalties | null,
  trigger: string
): Promise<Statement[]> {
  const last = await tenant.db.first<{ details: unknown }>(
    `SELECT details FROM audit_log
      WHERE organisation_id = $1 AND action = $2 AND object_type = 'contract' AND object_id = $3
      ORDER BY seq DESC LIMIT 1`,
    [tenant.organisationId, PENALTY_RECALCULATED, contractId]
  );
  const before =
    parsed<{ after?: Record<string, unknown> | null } | null>(last?.details ?? null)?.after ?? null;
  const after = result ? penaltySummary(result) : null;
  if (canonical(before) === canonical(after)) return [];
  return [
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: PENALTY_RECALCULATED,
      objectType: 'contract',
      objectId: contractId,
      details: { trigger, before, after },
    }),
  ];
}

/**
 * Recalculate a contract's penalties after a write that can move them and audit the change. Never fails
 * the write: an error becomes a notice. `scheduled` = the contract had or has a schedule; when false and
 * there is none now, nothing is read beyond the schedule itself.
 */
export async function penaltiesAfter(
  tenant: Tenant,
  contractId: string,
  trigger: string,
  options: { scheduled?: boolean } = {}
): Promise<void> {
  try {
    const result = await readContractPenalty(tenant, contractId);
    if (!result && !options.scheduled) return;
    const statements = await penaltyAuditStatements(tenant, contractId, result, trigger);
    if (statements.length > 0) await tenant.db.batch(statements);
  } catch (error) {
    reportNotice(
      tenant,
      { title: 'Impurity penalties not recalculated', reason: errorMessage(error) },
      { message: 'Penalty recalculation failed', fields: { contractId, trigger } }
    );
  }
}
