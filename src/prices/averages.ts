/**
 * Monthly average of a reference's prices: the mean of the prices published in the month (every
 * publishing day that has one), exact until the end and then rounded once, half up, to the
 * decimals of the reference's unit. Pure and browser-safe.
 */
import {
  add,
  amount,
  div,
  mul,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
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

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** "2018-12" as "Dec 2018". */
export function monthLabel(month: string): string {
  const [year, m] = month.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? '???'} ${year ?? ''}`;
}

/** "2018-11" as "Nov". */
export function monthShort(month: string): string {
  return MONTH_NAMES[Number(month.split('-')[1]) - 1] ?? '???';
}

/** The calendar month (YYYY-MM) of `now` in the time zone of the machine running the code (the user's). */
export function monthOf(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** The month (YYYY-MM) before `month`. */
export function previousMonth(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, '0')}`;
}

export interface MonthTile {
  /** YYYY-MM. */
  month: string;
  /** The same figure as the Monthly average card; null when the month has no prices. */
  average: string | null;
  count: number;
}

export interface MonthTiles {
  current: MonthTile;
  previous: MonthTile;
  /** Current against previous month, percent with one decimal (exact until rounded); null unless both have prices. */
  change: { direction: 'up' | 'down' | 'same'; pct: string } | null;
}

/** The two tiles at the top of a price page: the month of `now` and the month before it. */
export function monthTiles(averages: readonly MonthlyAverage[], now: Date): MonthTiles {
  const tile = (month: string): MonthTile => {
    const found = averages.find((a) => a.month === month);
    return { month, average: found?.average ?? null, count: found?.count ?? 0 };
  };
  const current = tile(monthOf(now));
  const previous = tile(previousMonth(current.month));
  let change: MonthTiles['change'] = null;
  if (current.average !== null && previous.average !== null && /[1-9]/.test(previous.average)) {
    const diff = sub(amount(current.average), amount(previous.average));
    const pct = roundTo(mul(div(diff, amount(previous.average)), amount('100')), 1);
    const text = toDecimalString(pct, 1);
    const negative = text.startsWith('-');
    const unsigned = negative ? text.slice(1) : text;
    const direction = /[1-9]/.test(unsigned) ? (negative ? 'down' : 'up') : 'same';
    change = { direction, pct: unsigned };
  }
  return { current, previous, change };
}
