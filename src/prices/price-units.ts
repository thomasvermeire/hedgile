/**
 * Prices are stored in USD per kg and shown in the reference's unit (USD/t, USD/lb or USD/kg).
 * Browser-safe and pure: exact decimals, rounded only at the end, only for display.
 */
import { amount, div, mul, roundTo, toDecimalString, type Amount } from '../units/decimal';
import { unitsPerKg, type Unit } from '../units/units';

/** Decimals a price is shown (and uploaded, downloaded) with, per unit. */
export const PRICE_PLACES: Record<Unit, number> = { mt: 2, lb: 4, kg: 5 };

const LABELS: Record<Unit, string> = { mt: 'USD/t', lb: 'USD/lb', kg: 'USD/kg' };

export function priceUnitLabel(unit: Unit): string {
  return LABELS[unit];
}

/** Decimals the stored USD/kg value keeps (the column is NUMERIC(24, 12)). */
const STORED_PLACES = 12;

/** A price given in `unit` (e.g. 11454.55 USD/t) as the stored USD per kg. */
export function priceToKg(value: string, unit: Unit): string {
  const kg = mul(amount(value), amount(unitsPerKg[unit]));
  return toDecimalString(kg, STORED_PLACES);
}

/** An exact USD/kg amount in `unit`, unrounded. */
export function kgToUnitAmount(kg: Amount, unit: Unit): Amount {
  return div(kg, amount(unitsPerKg[unit]));
}

/** A stored USD/kg value shown in `unit`: rounded half up to the unit's decimals, as plain text. */
export function priceFromKg(kg: string, unit: Unit): string {
  const places = PRICE_PLACES[unit];
  return toDecimalString(roundTo(kgToUnitAmount(amount(kg), unit), places), places);
}

export type Trend = 'up' | 'down' | 'same';

/** Compares two stored USD/kg values exactly; no previous price counts as "same" (black). */
export function trend(current: string, previous: string | null): Trend {
  if (previous === null) return 'same';
  const a = amount(current);
  const b = amount(previous);
  const left = a.num * b.den;
  const right = b.num * a.den;
  if (left > right) return 'up';
  if (left < right) return 'down';
  return 'same';
}
