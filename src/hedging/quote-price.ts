/**
 * Prices of quote days, as the hedging engine uses them. Pure and browser-safe, exact decimals.
 * KNOWN: the price published for that very day. LAST_KNOWN: the latest earlier price stands in.
 * UNPRICED: nothing has been published yet (no price on or before the day).
 */
import { add, amount, div, toDecimalString, type Amount } from '../units/decimal';

export type PriceStatus = 'KNOWN' | 'LAST_KNOWN' | 'UNPRICED';

export const PRICE_STATUS_LABELS: Record<PriceStatus, string> = {
  KNOWN: 'KNOWN',
  LAST_KNOWN: 'LAST KNOWN',
  UNPRICED: 'NO PRICE',
};

/** The price of one quote day: USD per kg of metal (12 decimals), its status and the date it was published for. */
export interface QuotePrice {
  price: string | null;
  status: PriceStatus;
  priceDate: string | null;
}

/** Decimals a stored price keeps (NUMERIC(24, 12)). */
export const PRICE_PLACES = 12;

/** A `priceOn` result (src/prices) as a QuotePrice. */
export function quotePriceOf(
  on: { value: string; status: 'KNOWN' | 'LAST_KNOWN'; date: string } | null
): QuotePrice {
  if (!on) return { price: null, status: 'UNPRICED', priceDate: null };
  return { price: on.value, status: on.status, priceDate: on.date };
}

/**
 * A price on an ESTIMATED QP (the event date it follows is not confirmed yet) is never fixed: a price
 * published for the quote day still shows, but as LAST KNOWN, so the line stays Not Yet Fixed and is not
 * frozen. Pure; a confirmed QP keeps its status.
 */
export function withEstimate(price: QuotePrice, estimated: boolean): QuotePrice {
  return estimated && price.status === 'KNOWN' ? { ...price, status: 'LAST_KNOWN' } : price;
}

/** The plain average of the prices (exact, unrounded); null when there is none or one is missing. */
export function averageAmount(prices: ReadonlyArray<string | null>): Amount | null {
  if (prices.length === 0 || prices.some((p) => p === null)) return null;
  const sum = prices.reduce<Amount>((acc, p) => add(acc, amount(p as string)), amount('0'));
  return div(sum, amount(String(prices.length)));
}

/** The plain average as a stored decimal (rounded once, at the end); null when it cannot be priced. */
export function averagePrice(prices: ReadonlyArray<string | null>): string | null {
  const avg = averageAmount(prices);
  return avg ? toDecimalString(avg, PRICE_PLACES) : null;
}

/** KNOWN only when every price is published for its own day; UNPRICED when any has no price at all. */
export function aggregateStatus(statuses: readonly PriceStatus[]): PriceStatus {
  if (statuses.length === 0 || statuses.includes('UNPRICED')) return 'UNPRICED';
  return statuses.every((s) => s === 'KNOWN') ? 'KNOWN' : 'LAST_KNOWN';
}
