/**
 * Pricing lines and hedging lines as the screens and the valuation read them. Pure and browser-safe.
 *
 * Lines are never edited once KNOWN; a change adds a reversal line (negative, same figures) and a new
 * line. So a line list holds originals, their reversals and their replacements: an ACTIVE line is one
 * that is not a reversal and has not been reversed. Totals add every row, reversals included, so a
 * reversed line and its reversal cancel out.
 */
import { add, amount, mul, roundValue, toDecimalString, type Amount } from '../units/decimal';
import { pricingLinePrice } from './plan';
import type { QpRule } from './qp';
import type { PriceStatus } from './quote-price';

export interface HedgingLine {
  id: string;
  pricingLineId: string;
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

export interface PricingLine {
  id: string;
  contractId: string;
  itemId: string;
  lotId: string | null;
  direction: 'purchase' | 'sale';
  lineKind: 'physical' | 'paper';
  metal: string;
  referenceId: string;
  market: string;
  referenceName: string;
  qpType: 'avg' | 'spot';
  qpRule: QpRule;
  qpMonth: string;
  qpStart: string;
  qpEnd: string;
  /** kg of metal, 5 decimals; negative on a reversal line. */
  quantityKg: string;
  payablePct: string | null;
  currency: string;
  /** Average of the active hedging lines, USD per kg of metal; null when a line has no price. */
  price: string | null;
  priceStatus: PriceStatus;
  isReversal: boolean;
  reversesLineId: string | null;
  reversed: boolean;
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
export type PricingLineRow = Omit<PricingLine, 'price' | 'priceStatus' | 'hedgingLineCount'>;

/** A pricing line with its calculated price (the average of its active hedging lines). */
export function viewPricingLine(row: PricingLineRow, hedging: readonly HedgingLine[]): PricingLine {
  const active = hedging.filter(isActive);
  const { price, status } = isActive(row)
    ? pricingLinePrice(active)
    : { price: null, status: 'UNPRICED' as const };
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
