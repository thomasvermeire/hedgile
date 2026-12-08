/**
 * Deviation of an actual figure from the expected one, in percent, exact (no floats), and the
 * strict "more than the tolerance" rule of the organisation's parameters: a field is flagged only
 * when its deviation is strictly more than the tolerance (exactly at it passes).
 * Pure and browser-safe.
 */
import { amount, div, mul, roundTo, sub, toDecimalString, type Amount } from '../units/decimal.js';

const HUNDRED = amount('100');
const ZERO = amount('0');

const sign = (a: Amount): -1 | 0 | 1 => (a.num < 0n ? -1 : a.num > 0n ? 1 : 0);
const abs = (a: Amount): Amount => (a.num < 0n ? { num: -a.num, den: a.den } : a);

/** The compare result of two exact amounts: -1, 0 or 1. */
export function compare(a: Amount, b: Amount): -1 | 0 | 1 {
  return sign(sub(a, b));
}

/**
 * (actual - expected) / |expected| x 100, signed, exact. Null when `expected` is 0 and `actual` is
 * not (the relative deviation is undefined); 0 when both are 0.
 */
export function deviation(expected: Amount, actual: Amount): Amount | null {
  if (sign(expected) === 0) return sign(actual) === 0 ? ZERO : null;
  return mul(div(sub(actual, expected), abs(expected)), HUNDRED);
}

/**
 * Whether the deviation is strictly more than `tolerancePct` percent (either direction). An
 * undefined deviation (expected 0, actual not 0) always exceeds it, as `exceedsTolerance` does.
 */
export function exceeds(expected: Amount, actual: Amount, tolerancePct: Amount): boolean {
  const dev = deviation(expected, actual);
  if (dev === null) return true;
  return compare(abs(dev), tolerancePct) > 0;
}

/** The deviation as a plain decimal with 5 decimals (rounded once, half up); null when undefined. */
export function deviationText(expected: Amount, actual: Amount): string | null {
  const dev = deviation(expected, actual);
  return dev === null ? null : toDecimalString(roundTo(dev, 5), 5);
}

/**
 * A deviation as shown to people: "+11.2%", "-0.014%", "0%". One decimal from 1% up, three below
 * (so a tiny deviation is not shown as zero).
 */
export function formatDeviation(text: string | null): string {
  if (text === null) return 'n/a';
  const n = amount(text);
  if (sign(n) === 0) return '0%';
  const places = compare(abs(n), amount('1')) >= 0 ? 1 : 3;
  const rounded = toDecimalString(roundTo(n, places), places);
  const trimmed = rounded.includes('.') ? rounded.replace(/0+$/, '').replace(/\.$/, '') : rounded;
  const shown = trimmed === '' || trimmed === '-0' ? '0' : trimmed;
  return `${sign(n) > 0 && !shown.startsWith('-') ? '+' : ''}${shown}%`;
}

/** The tolerance (a number from the parameters, e.g. 5 or 2.5) as an exact amount. */
export function toleranceAmount(tolerancePct: number): Amount {
  return amount(String(tolerancePct));
}
