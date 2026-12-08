/**
 * Monthly average of a reference's prices: the mean of the prices published in the month (every
 * publishing day that has one), exact until the end and then rounded once, half up, to the
 * decimals of the reference's unit. Pure and browser-safe.
 */
import { add, amount, div, roundTo, toDecimalString, type Amount } from '../units/decimal';
import type { Unit } from '../units/units';
import { PRICE_PLACES, kgToUnitAmount } from './price-units';

export interface MonthlyAverage {
  /** YYYY-MM. */
  month: string;
  /** In the reference's unit, rounded for display. */
  average: string;
  /** How many prices the month has. */
  count: number;
}

/** The average of USD/kg values in `unit`, rounded once at the end. Null for no values. */
export function averageIn(valuesKg: readonly string[], unit: Unit): string | null {
  if (valuesKg.length === 0) return null;
  let sum: Amount = amount('0');
  for (const v of valuesKg) sum = add(sum, amount(v));
  const mean = div(sum, amount(String(valuesKg.length)));
  const places = PRICE_PLACES[unit];
  return toDecimalString(roundTo(kgToUnitAmount(mean, unit), places), places);
}

/** The monthly averages of `prices` (any order), newest month first. */
export function monthlyAverages(
  prices: readonly { date: string; valueKg: string }[],
  unit: Unit
): MonthlyAverage[] {
  const byMonth = new Map<string, string[]>();
  for (const p of prices) {
    const month = p.date.slice(0, 7);
    const list = byMonth.get(month);
    if (list) list.push(p.valueKg);
    else byMonth.set(month, [p.valueKg]);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, values]) => ({
      month,
      average: averageIn(values, unit) as string,
      count: values.length,
    }));
}
