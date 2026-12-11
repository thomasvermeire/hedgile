/** Reads behind the hedging line tables: every hedging line with its pricing line and contract, filtered. */
import type { Tenant } from '../tenancy/tenant.js';
import { getMetalPricingLine, hedgingLinesFor, listMetalPricingLines } from './hedging.server.js';
import { hedgingTotals } from './lines.js';
import { exposureRange, type ExposureRow } from './quantity-basis.js';
import { amount, add, toDecimalString } from '../units/decimal.js';
import {
  groupReversals,
  type HedgingFilter,
  type HedgingLineRow,
  type HedgingOverview,
} from './views.js';

async function contractNumbers(tenant: Tenant): Promise<Map<string, string>> {
  const rows = await tenant.db.query<{ id: string; number: string }>(
    'SELECT id, number FROM contracts WHERE organisation_id = $1',
    [tenant.organisationId]
  );
  return new Map(rows.map((r) => [r.id, r.number]));
}

async function tolerancesOf(tenant: Tenant): Promise<Map<string, string | null>> {
  const rows = await tenant.db.query<{ id: string; tolerancePct: string | null }>(
    'SELECT id, trim_scale(tolerance_pct)::text AS "tolerancePct" FROM contract_items WHERE organisation_id = $1',
    [tenant.organisationId]
  );
  return new Map(rows.map((r) => [r.id, r.tolerancePct]));
}

/**
 * The hedging lines of the organisation (originals, reversals and replacements) with the pricing line and
 * contract each belongs to, in contract, pricing line and quote day order. The filters combine; the totals
 * are those of the lines shown, the filter options those of every pricing line.
 */
export async function listHedgingLineRows(
  tenant: Tenant,
  filter: HedgingFilter = {}
): Promise<HedgingOverview> {
  const every = await listMetalPricingLines(tenant, { kind: 'final' });
  const numbers = await contractNumbers(tenant);
  const pricing = every.filter(
    (p) =>
      (!filter.contractId || p.contractId === filter.contractId) &&
      (!filter.metal || p.metal === filter.metal) &&
      (!filter.qp || p.qpMonth === filter.qp) &&
      (!filter.pricingLineId || p.id === filter.pricingLineId)
  );
  const lines: HedgingLineRow[] = [];
  const exposure: ExposureRow[] = [];
  const tolerances = await tolerancesOf(tenant);
  for (const p of pricing) {
    const all = await hedgingLinesFor(tenant, p.id);
    // Reversals net the lines they reverse, so the plain sum is the expected quantity.
    const expected = all.reduce((sum, h) => add(sum, amount(h.quantityKg)), amount('0'));
    if (all.length > 0)
      exposure.push({
        ...exposureRange(toDecimalString(expected, 5), tolerances.get(p.itemId) ?? null),
        pricingLineId: p.id,
        contractId: p.contractId,
        contractNumber: numbers.get(p.contractId) ?? p.contractId,
        metal: p.metal,
        side: p.side,
      });
    for (const h of groupReversals(all)) {
      if (filter.status && h.status !== filter.status) continue;
      if (filter.backtrading !== undefined && h.backtrading !== filter.backtrading) continue;
      lines.push({
        ...h,
        contractId: p.contractId,
        contractNumber: numbers.get(p.contractId) ?? p.contractId,
        side: p.side,
        itemId: p.itemId,
        metal: p.metal,
        lineKind: p.lineKind,
        market: p.market,
        referenceName: p.referenceName,
        qpType: p.qpType,
        qpMonth: p.qpMonth,
        qpStart: p.qpStart,
        qpEnd: p.qpEnd,
        currency: p.currency,
      });
    }
  }
  const contractIds = [...new Set(every.map((p) => p.contractId))];
  return {
    lines,
    totals: hedgingTotals(lines),
    exposure,
    options: {
      metals: [...new Set(every.map((p) => p.metal))].sort(),
      qpMonths: [...new Set(every.flatMap((p) => (p.qpMonth ? [p.qpMonth] : [])))].sort(),
      contracts: contractIds
        .map((id) => ({ id, number: numbers.get(id) ?? id }))
        .sort((a, b) => a.number.localeCompare(b.number)),
    },
  };
}

/** One pricing line with its hedging lines, or null when it is not this organisation's. */
export async function getPricingLineWithLines(tenant: Tenant, pricingLineId: string) {
  const pricingLine = await getMetalPricingLine(tenant, pricingLineId);
  if (!pricingLine) return null;
  const { lines, totals } = await listHedgingLineRows(tenant, { pricingLineId });
  return { pricingLine, lines, totals };
}
