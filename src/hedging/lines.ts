/**
 * Pricing lines and hedging lines as the screens and the valuation read them. Pure and browser-safe.
 *
 * A pricing line is the contracts module's `pricing_lines` row (one per pricing condition of an item),
 * completed by the engine. Hedging lines are never edited once KNOWN; a change adds a reversal line
 * (negative, same figures) and a new line. So a hedging line list holds originals, their reversals and
 * their replacements: an ACTIVE line is one that is not a reversal and has not been reversed. Totals add
 * every row, reversals included, so a reversed line and its reversal cancel out.
 */
import { add, amount, mul, roundValue, toDecimalString, type Amount } from '../units/decimal';
import { pricingLinePrice } from './plan';
import type { QpEvent } from '../contracts/contracts';
import type { QpRule } from './qp';
import type { PriceStatus } from './quote-price';

export interface HedgingLine {
  id: string;
  pricingLineId: string;
  /** Set when the quantity belongs to a lot (lines are kept per lot when the item has lots). */
  lotId: string | null;
  quoteDay: string;
  /** kg of metal, 5 decimals; negative on a reversal line. */
  quantityKg: string;
  /** USD per kg of metal (12 decimals); null while UNPRICED. */
  price: string | null;
  status: PriceStatus;
  priceDate: string | null;
  isReversal: boolean;
  reversesLineId: string | null;
  /** Another line reverses this one. */
  reversed: boolean;
  backtrading: boolean;
  systemDate: string;
  postingDate: string;
}

/** A Metal Pricing Line: what a contract item prices on its final QP, for one metal. */
export interface MetalPricingLine {
  id: string;
  contractId: string;
  itemId: string;
  /** buy: purchase contract; sell: sales contract. */
  side: 'buy' | 'sell';
  lineKind: 'physical' | 'paper';
  /** `final` settles the contract and has hedging lines; `provisional` prices the provisional invoice and has none. */
  kind: 'final' | 'provisional';
  /** The QP follows an event whose date is not confirmed: it was resolved from the best estimate. */
  qpEstimated: boolean;
  /** The event the QP follows (title transfer or delivery); null for a QP that follows no event. */
  qpEvent: QpEvent | null;
  metal: string;
  referenceId: string;
  market: string;
  referenceName: string;
  qpType: 'avg' | 'spot';
  qpRule: QpRule;
  /**
   * The QP month is named by the contract (fixed_month, or month_average of a stated month with no event,
   * bug 6b1f1136): it never moves. Left out by older callers: read from `qpRule` alone.
   */
  qpFixed?: boolean;
  /** The QP month as resolved by the engine (YYYY-MM); null until the engine has run. */
  qpMonth: string | null;
  qpStart: string | null;
  qpEnd: string | null;
  /** kg of contained metal, 100 %: neither payable % nor provisional % applied (see quantity-basis.ts). */
  quantityKg: string | null;
  payablePct: string;
  currency: string;
  /** Average of the active hedging lines, USD per kg of metal; null when a line has no price. */
  price: string | null;
  priceStatus: PriceStatus;
  backtrading: boolean;
  systemDate: string;
  postingDate: string;
  /** The active hedging lines. */
  hedgingLineCount: number;
}

/** Not a reversal, and not reversed: the lines that count for the price. */
export const isActive = (line: { isReversal: boolean; reversed: boolean }): boolean =>
  !line.isReversal && !line.reversed;

/** The columns of a pricing line row as stored (everything but the calculated price and line count). */
export type MetalPricingLineRow = Omit<
  MetalPricingLine,
  'price' | 'priceStatus' | 'hedgingLineCount'
>;

/** A pricing line with its calculated price (the average of its active hedging lines). */
export function viewPricingLine(
  row: MetalPricingLineRow,
  hedging: readonly HedgingLine[]
): MetalPricingLine {
  const active = hedging.filter(isActive);
  const { price, status } = pricingLinePrice(active);
  return { ...row, price, priceStatus: status, hedgingLineCount: active.length };
}

export interface HedgingTotals {
  /** Sum of every row, reversals included: the quantity that counts. kg of metal, 5 decimals. */
  quantityKg: string;
  /** Sum of quantity x price over the rows that have a price (USD, rounded once at the end). */
  valueUsd: string;
  /** Active lines without a price (UNPRICED) are left out of the value; their count tells how complete it is. */
  unpricedCount: number;
}

/** The totals of a list of hedging lines: quantity and value, reversals netting the lines they reverse. */
export function hedgingTotals(lines: readonly HedgingLine[]): HedgingTotals {
  let quantity: Amount = amount('0');
  let value: Amount = amount('0');
  let unpricedCount = 0;
  for (const line of lines) {
    quantity = add(quantity, amount(line.quantityKg));
    if (line.price === null) {
      if (isActive(line)) unpricedCount += 1;
    } else value = add(value, mul(amount(line.quantityKg), amount(line.price)));
  }
  return {
    quantityKg: toDecimalString(quantity, 5),
    valueUsd: toDecimalString(roundValue(value), 2),
    unpricedCount,
  };
}
