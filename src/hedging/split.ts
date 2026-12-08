/**
 * Splitting a pricing line into hedging lines, one per quote day, quantity spread equally.
 * Pure and browser-safe, exact decimals.
 *
 * Equal parts rarely fit 5 decimals (355,000 kg over 22 days is 16,136.363636... kg), and rounding every
 * part would leave the lines a little off the pricing line. So the split rounds the running total instead:
 * line i gets round(total * i / n) - round(total * (i - 1) / n). Every line is the equal share rounded
 * to 5 decimals, give or take 0.00001 kg, and the lines add up to the pricing line exactly.
 */
import { amount, div, mul, roundQuantity, sub, toDecimalString } from '../units/decimal';

export interface HedgingSlice {
  quoteDay: string;
  /** kg of metal, 5 decimals. */
  quantityKg: string;
}

/** The pricing line quantity (kg of metal, any sign) split over the given quote days. Needs at least one day. */
export function splitQuantity(totalKg: string, quoteDays: readonly string[]): HedgingSlice[] {
  if (quoteDays.length === 0) throw new RangeError('A pricing line needs at least one quote day');
  const total = amount(totalKg);
  const n = amount(String(quoteDays.length));
  let previous = amount('0');
  return quoteDays.map((quoteDay, index) => {
    const running = roundQuantity(mul(total, div(amount(String(index + 1)), n)));
    const share = sub(running, previous);
    previous = running;
    return { quoteDay, quantityKg: toDecimalString(share, 5) };
  });
}
