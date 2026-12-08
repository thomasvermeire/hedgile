/**
 * What a valuation run records per hedging line, and how a line is classified on a run date.
 * Pure and browser-safe (no database, no React).
 *
 * Per lot (the lines are kept per lot), a hedging line is:
 *   delivered      its delivery date (the lot's, else the contract's) is on or before the run date
 *   fixed          its quote day is on or before the run date and a price is published for it (posted
 *                  on or before the run date); it is valued at that price. KNOWN lines keep their own
 *                  frozen price unless the run re-prices them (`includeKnown`)
 *   not fixed      valued at the closing rate: the last known quote of its reference on the run date
 * The four combinations are the buckets the Metal Report adds up (workbook sheets PO/SO, columns
 * "Delivered & Fixed" ... "Not Yet Delivered & Not Yet Fixed").
 */
import { amount, mul, type Amount } from '../units/decimal';

export type Side = 'buy' | 'sell';
export type LineKind = 'physical' | 'paper';
export type Bucket = 'delivered_fixed' | 'delivered_not_fixed' | 'open_fixed' | 'open_not_fixed';

export const BUCKET_LABELS: Record<Bucket, string> = {
  delivered_fixed: 'Delivered & fixed',
  delivered_not_fixed: 'Delivered & not yet fixed',
  open_fixed: 'Not yet delivered & fixed',
  open_not_fixed: 'Not yet delivered & not yet fixed',
};

/** A hedging line as the run classified and stored it. */
export interface RunLine {
  id: string;
  hedgingLineId: string;
  pricingLineId: string;
  contractId: string;
  contractNumber: string;
  itemId: string;
  lotId: string | null;
  lotNumber: string | null;
  side: Side;
  lineKind: LineKind;
  metal: string;
  referenceId: string;
  quoteDay: string;
  deliveryDate: string;
  /** kg of metal, negative on a reversal line. */
  quantityKg: string;
  delivered: boolean;
  fixed: boolean;
  /** USD per kg the line is valued at: its own price when fixed, else the closing rate. */
  price: string;
  closingPrice: string;
  isReversal: boolean;
  storedStatus: 'KNOWN' | 'LAST_KNOWN' | 'UNPRICED';
}

export const bucketOf = (line: { delivered: boolean; fixed: boolean }): Bucket =>
  line.delivered
    ? line.fixed
      ? 'delivered_fixed'
      : 'delivered_not_fixed'
    : line.fixed
      ? 'open_fixed'
      : 'open_not_fixed';

/** Quantity x price, exact (no rounding): rounding happens once, on the report figure. */
export const lineValue = (line: Pick<RunLine, 'quantityKg' | 'price'>): Amount =>
  mul(amount(line.quantityKg), amount(line.price));

/** What the run knows about the market on its date: only quotes posted on or before the run date. */
export interface PriceBook {
  runDate: string;
  /** The last known quote per reference on the run date. */
  closing: ReadonlyMap<string, { value: string; date: string }>;
  /** The quotes per reference by quote day (USD per kg), published on or before the run date. */
  published: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/** A hedging line as stored, with where it belongs: the input of the classification. */
export interface SourceLine {
  hedgingLineId: string;
  pricingLineId: string;
  contractId: string;
  contractNumber: string;
  itemId: string;
  lotId: string | null;
  lotNumber: string | null;
  side: Side;
  lineKind: LineKind;
  metal: string;
  referenceId: string;
  quoteDay: string;
  deliveryDate: string;
  quantityKg: string;
  storedPrice: string | null;
  storedStatus: RunLine['storedStatus'];
  isReversal: boolean;
}

export class MissingClosingPriceError extends Error {
  constructor(referenceId: string, runDate: string) {
    super(`No price of ${referenceId} is published on or before ${runDate}`);
    this.name = 'MissingClosingPriceError';
  }
}

/** The price a line is fixed at on the run date, or null while it is not fixed. */
export function fixedPriceOf(
  source: Pick<SourceLine, 'referenceId' | 'quoteDay' | 'storedPrice' | 'storedStatus'>,
  book: PriceBook,
  includeKnown: boolean
): string | null {
  if (source.quoteDay > book.runDate) return null;
  const published = book.published.get(source.referenceId)?.get(source.quoteDay);
  if (published === undefined) return null;
  if (source.storedStatus === 'KNOWN' && !includeKnown && source.storedPrice !== null) {
    return source.storedPrice;
  }
  return published;
}

/** Classifies one hedging line on the run date. Throws MissingClosingPriceError without a closing rate. */
export function classifyLine(
  source: SourceLine,
  book: PriceBook,
  includeKnown: boolean
): Omit<RunLine, 'id'> {
  const closing = book.closing.get(source.referenceId);
  if (!closing) throw new MissingClosingPriceError(source.referenceId, book.runDate);
  const fixedPrice = fixedPriceOf(source, book, includeKnown);
  return {
    hedgingLineId: source.hedgingLineId,
    pricingLineId: source.pricingLineId,
    contractId: source.contractId,
    contractNumber: source.contractNumber,
    itemId: source.itemId,
    lotId: source.lotId,
    lotNumber: source.lotNumber,
    side: source.side,
    lineKind: source.lineKind,
    metal: source.metal,
    referenceId: source.referenceId,
    quoteDay: source.quoteDay,
    deliveryDate: source.deliveryDate,
    quantityKg: source.quantityKg,
    delivered: source.deliveryDate <= book.runDate,
    fixed: fixedPrice !== null,
    price: fixedPrice ?? closing.value,
    closingPrice: closing.value,
    isReversal: source.isReversal,
    storedStatus: source.storedStatus,
  };
}
