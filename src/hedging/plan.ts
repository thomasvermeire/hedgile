/**
 * The hedging lines of a pricing line, planned in memory: the quantity split over the quote days
 * (src/hedging/split.ts), each line priced with its quote day's price: KNOWN when that day has a
 * published price, LAST KNOWN when the latest earlier price stands in, UNPRICED before any price.
 * The pricing line shows the plain average of its hedging lines (src/hedging/quote-price.ts).
 */
import { splitQuantity } from './split';
import { aggregateStatus, averagePrice, type PriceStatus, type QuotePrice } from './quote-price';

export interface PlannedHedgingLine extends QuotePrice {
  quoteDay: string;
  /** kg of metal, 5 decimals. */
  quantityKg: string;
}

/** Split `totalKg` over `quoteDays` and price each line; `prices[i]` is the price of `quoteDays[i]`. */
export function planHedgingLines(
  totalKg: string,
  quoteDays: readonly string[],
  prices: readonly QuotePrice[]
): PlannedHedgingLine[] {
  if (prices.length !== quoteDays.length) {
    throw new RangeError('There must be one price per quote day');
  }
  return splitQuantity(totalKg, quoteDays).map((slice, i) => ({
    ...slice,
    ...(prices[i] as QuotePrice),
  }));
}

/** What a pricing line shows, calculated from its (active) hedging lines. */
export function pricingLinePrice(lines: ReadonlyArray<QuotePrice>): {
  price: string | null;
  status: PriceStatus;
} {
  return {
    price: averagePrice(lines.map((l) => l.price)),
    status: aggregateStatus(lines.map((l) => l.status)),
  };
}
