/**
 * Strategic inventory build-ups: preview the selection (totals and the auditor notice), book it, edit its memo,
 * and read what the Metal Report needs. A booking writes the build-up, its lots, the provenance of its figures
 * and the audit row in one batch. Business rules only (no Hono, no React).
 */
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, div, roundValue, toDecimalString, type Amount } from '../units/decimal.js';
import {
  listEligibleLots,
  requireCompanyAndMetal,
  StrategicInputError,
} from './eligible.server.js';
import {
  AUDITOR_NOTICE,
  bookInput,
  lotSelection,
  type BuildPreview,
  type EligibleLot,
  type LotSelection,
  type MemoSource,
  type StrategicBuild,
  type StrategicBuildLot,
} from './strategic.js';

export class BuildNotFoundError extends Error {
  constructor(id: string) {
    super(`Strategic inventory build-up ${id} not found`);
    this.name = 'BuildNotFoundError';
  }
}

const ZERO = amount('0');

/** The selection with its totals: what the user sees before confirming. Refuses lots that are not eligible. */
export async function previewBuild(
  tenant: Tenant,
  rawSelection: LotSelection
): Promise<BuildPreview> {
  const selection = lotSelection.parse(rawSelection);
  const { companyId, metal } = await requireCompanyAndMetal(
    tenant,
    selection.companyId,
    selection.metal
  );
  const wanted = new Set(selection.lotIds);
  const eligible = await listEligibleLots(tenant, companyId, metal);
  const lots = eligible.filter((l) => wanted.has(l.lotId));
  const missing = [...wanted].filter((id) => !lots.some((l) => l.lotId === id));
  if (missing.length > 0) {
    throw new StrategicInputError(
      'lotIds',
      'Some selected lots cannot go strategic: only purchased lots final in quantity and price, not yet strategic, of this company and metal'
    );
  }
  let kg = ZERO;
  let value = ZERO;
  for (const lot of lots) {
    kg = add(kg, amount(lot.metalKg));
    value = add(value, exactValue(lot));
  }
  return {
    companyId,
    metal,
    lots,
    totalKg: toDecimalString(kg, 5),
    totalValueUsd: toDecimalString(roundValue(value), 2),
    averagePrice: toDecimalString(kg.num === 0n ? ZERO : div(value, kg), 6),
    requiresAuditorApproval: true,
    auditorNotice: AUDITOR_NOTICE,
  };
}

/** kg x unit price of a lot, exact (its rounded display value is not summed). */
const exactValue = (lot: EligibleLot): Amount => {
  const kg = amount(lot.metalKg);
  const unit = amount(lot.unitPrice);
  return { num: kg.num * unit.num, den: kg.den * unit.den };
};

type BuildRow = Omit<StrategicBuild, 'lots'>;
interface LotRow extends StrategicBuildLot {
  buildId: string;
}

const buildSelect = `SELECT b.id, b.number, b.company_id AS "companyId", co.name AS "companyName", b.metal,
    b.total_kg::text AS "totalKg", b.total_value::text AS "totalValueUsd", b.memo,
    b.memo_source AS "memoSource", b.auditor_notice_acknowledged AS "auditorNoticeAcknowledged",
    b.system_date AS "systemDate", b.posting_date AS "postingDate"
  FROM strategic_builds b JOIN companies co ON co.id = b.company_id`;

async function withLots(tenant: Tenant, rows: BuildRow[]): Promise<StrategicBuild[]> {
  if (rows.length === 0) return [];
  const lots = await tenant.db.query<LotRow>(
    `SELECT build_id AS "buildId", lot_id AS "lotId", lot_number AS "lotNumber",
            contract_number AS "contractNumber", metal_kg::text AS "metalKg",
            unit_price::text AS "unitPrice", round(value, 2)::text AS "valueUsd"
       FROM strategic_build_lots
      WHERE organisation_id = $1 AND build_id = ANY($2::text[]) ORDER BY unit_price, lot_number`,
    [tenant.organisationId, rows.map((r) => r.id)]
  );
  return rows.map((row) => ({
    ...row,
    lots: lots.filter((l) => l.buildId === row.id).map(({ buildId: _buildId, ...lot }) => lot),
  }));
}

export async function listBuilds(tenant: Tenant): Promise<StrategicBuild[]> {
  const rows = await tenant.db.query<BuildRow>(
    `${buildSelect} WHERE b.organisation_id = $1 ORDER BY b.seq DESC`,
    [tenant.organisationId]
  );
  return withLots(tenant, rows);
}

export async function getBuild(tenant: Tenant, id: string): Promise<StrategicBuild | null> {
  const rows = await tenant.db.query<BuildRow>(
    `${buildSelect} WHERE b.organisation_id = $1 AND b.id = $2`,
    [tenant.organisationId, id]
  );
  return (await withLots(tenant, rows))[0] ?? null;
}

/**
 * Books the build-up: the selection is checked again (a lot may have gone strategic meanwhile), the user must
 * have acknowledged the auditor notice, and the build-up, its lots, the provenance of every figure and the audit
 * row are written together. The memo is stored with it. Returns the id.
 */
export async function bookBuild(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = bookInput.parse(rawInput);
  const preview = await previewBuild(tenant, input);
  const id = newId('sb');
  const memo = input.memo;
  const memoSource: MemoSource =
    memo === '' ? 'none' : input.memoSource === 'none' ? 'user' : input.memoSource;
  const lotInputs = preview.lots.map((l) => ({
    name: `lot ${l.lotNumber}`,
    value: `${l.metalKg} kg x ${toDecimalString(amount(l.unitPrice), 6)} USD/kg`,
    source: l.contractNumber,
  }));
  const field = (name: string) => ({
    objectType: 'strategic_build',
    objectId: id,
    field: name,
    trigger: 'manual' as const,
    mode: 'manual' as const,
    inputs: [
      { name: 'company', value: preview.companyId },
      { name: 'metal', value: preview.metal },
      ...lotInputs,
    ].slice(0, 30),
  });
  await tenant.db.batch([
    sql(
      `INSERT INTO strategic_builds (id, organisation_id, number, company_id, metal, total_kg, total_value,
                                     memo, memo_source, auditor_notice_acknowledged, posting_date, created_by)
       SELECT $1, $2, 'SB' || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0'),
              $3, $4, $5, $6, $7, $8, TRUE, $9, $10
         FROM strategic_builds WHERE organisation_id = $2`,
      id,
      tenant.organisationId,
      preview.companyId,
      preview.metal,
      preview.totalKg,
      preview.totalValueUsd,
      memo,
      memoSource,
      postingDate,
      tenant.userId
    ),
    ...preview.lots.map((l) =>
      sql(
        `INSERT INTO strategic_build_lots (id, organisation_id, build_id, lot_id, lot_number, contract_number,
                                           metal, metal_kg, unit_price, value)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::numeric * $11::numeric)`,
        newId('sbl'),
        tenant.organisationId,
        id,
        l.lotId,
        l.lotNumber,
        l.contractNumber,
        preview.metal,
        l.metalKg,
        l.unitPrice,
        l.metalKg,
        l.unitPrice
      )
    ),
    provenanceStatement(tenant, {
      ...field('totalKg'),
      value: `${preview.totalKg} kg`,
      formula: 'Σ kg of metal of the selected lots (their active hedging lines, net of reversals)',
    }),
    provenanceStatement(tenant, {
      ...field('totalValue'),
      value: `${preview.totalValueUsd} USD`,
      formula: 'Σ kg of metal x weighted average price (USD/kg) of the selected lots, rounded once',
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'strategic_build.booked',
      objectType: 'strategic_build',
      objectId: id,
      details: {
        companyId: preview.companyId,
        metal: preview.metal,
        lotIds: preview.lots.map((l) => l.lotId),
        totalKg: preview.totalKg,
        totalValueUsd: preview.totalValueUsd,
        postingDate,
        auditorNoticeAcknowledged: true,
        memoSource,
      },
    }),
  ]);
  return id;
}

/** Replaces the memo of a booked build-up with the user's own text (audited). Null: not this organisation's. */
export async function updateBuildMemo(
  tenant: Tenant,
  id: string,
  memo: string
): Promise<StrategicBuild | null> {
  const existing = await getBuild(tenant, id);
  if (!existing) return null;
  await tenant.db.batch([
    sql(
      `UPDATE strategic_builds SET memo = $3, memo_source = 'user', updated_at = now_iso()
        WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      id,
      memo
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'strategic_build.memo_edited',
      objectType: 'strategic_build',
      objectId: id,
      details: { number: existing.number, previousSource: existing.memoSource },
    }),
  ]);
  return getBuild(tenant, id);
}

/**
 * What the Metal Report shows as the strategic build-up of a metal: the sum of the build-ups posted on or
 * before the date (kg and USD). `companyId` null counts every company. Undefined when there is none, so a
 * report without a build-up is exactly the report without the input.
 */
export async function strategicBuildUp(
  tenant: Tenant,
  filter: { companyId: string | null; metal: string; asOf: string }
): Promise<{ kg: string; valueUsd: string } | undefined> {
  const row = await tenant.db.first<{ kg: string | null; value: string | null }>(
    `SELECT SUM(total_kg)::text AS kg, SUM(total_value)::text AS value
       FROM strategic_builds
      WHERE organisation_id = $1 AND lower(metal) = lower($2) AND posting_date <= $3
        AND ($4::text IS NULL OR company_id = $4)`,
    [tenant.organisationId, filter.metal, filter.asOf, filter.companyId]
  );
  if (!row?.kg) return undefined;
  return { kg: row.kg, valueUsd: row.value ?? '0' };
}
