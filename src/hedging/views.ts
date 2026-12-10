/**
 * The line tables as the browser needs them: a hedging line with the pricing line and contract it belongs
 * to, the filters of Process > Hedging, and the stable URLs other screens link to. Pure and browser-safe.
 *
 * URL scheme (the Metal Report drill-down links here):
 *   /process/hedging                      every hedging line
 *   /process/hedging?pricingLine=<id>     the lines of one pricing line
 *   /process/hedging?contract=<id>        the lines of one contract
 *   /process/hedging?metal=Nickel         one metal (its name)
 *   /process/hedging?qp=2019-01           lines whose pricing line has this QP month (YYYY-MM)
 *   /process/hedging?status=KNOWN         KNOWN, LAST_KNOWN or UNPRICED lines
 *   /process/hedging?backtrading=yes      only backtrading lines (`no`: only the others)
 * The filters combine (`&`). The contract page has the same tables under its Pricing lines and Hedging lines tabs.
 */
import type { HedgingLine, HedgingTotals } from './lines';
import type { ExposureRow } from './quantity-basis';
import type { PriceStatus } from './quote-price';

export const HEDGING_PATH = '/process/hedging';

export interface HedgingLineRow extends HedgingLine {
  contractId: string;
  contractNumber: string;
  side: 'buy' | 'sell';
  itemId: string;
  metal: string;
  lineKind: 'physical' | 'paper';
  market: string;
  referenceName: string;
  qpType: 'avg' | 'spot';
  qpMonth: string | null;
  qpStart: string | null;
  qpEnd: string | null;
  currency: string;
}

/**
 * Puts each reversal line right after the line it reverses (its replacement follows, as it was written
 * after). A reversal whose original is not in the list keeps its place.
 */
export function groupReversals<
  T extends { id: string; isReversal: boolean; reversesLineId: string | null },
>(lines: readonly T[]): T[] {
  const ids = new Set(lines.map((l) => l.id));
  const reversalOf = new Map<string, T>();
  for (const l of lines)
    if (l.isReversal && l.reversesLineId && ids.has(l.reversesLineId))
      reversalOf.set(l.reversesLineId, l);
  const grouped = new Set(reversalOf.values());
  const result: T[] = [];
  for (const l of lines) {
    if (grouped.has(l)) continue;
    result.push(l);
    const reversal = reversalOf.get(l.id);
    if (reversal) result.push(reversal);
  }
  return result;
}

export const PRICE_STATUSES = [
  'KNOWN',
  'LAST_KNOWN',
  'UNPRICED',
] as const satisfies readonly PriceStatus[];

export interface HedgingFilter {
  metal?: string;
  /** QP month of the pricing line, YYYY-MM. */
  qp?: string;
  contractId?: string;
  pricingLineId?: string;
  status?: PriceStatus;
  backtrading?: boolean;
}

/** The address of the hedging lines page for a filter (see the URL scheme above). */
export function hedgingUrl(filter: HedgingFilter = {}): string {
  const query = new URLSearchParams();
  if (filter.metal) query.set('metal', filter.metal);
  if (filter.qp) query.set('qp', filter.qp);
  if (filter.contractId) query.set('contract', filter.contractId);
  if (filter.pricingLineId) query.set('pricingLine', filter.pricingLineId);
  if (filter.status) query.set('status', filter.status);
  if (filter.backtrading !== undefined) query.set('backtrading', filter.backtrading ? 'yes' : 'no');
  const text = query.toString();
  return text ? `${HEDGING_PATH}?${text}` : HEDGING_PATH;
}

export interface HedgingOverview {
  lines: HedgingLineRow[];
  totals: HedgingTotals;
  /** Per pricing line shown: expected payable metal with min / max from the item's tolerance. */
  exposure: ExposureRow[];
  options: { metals: string[]; qpMonths: string[]; contracts: { id: string; number: string }[] };
}
