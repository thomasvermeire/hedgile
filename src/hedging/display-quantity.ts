/**
 * Display rounding of kg quantities on the Pricing lines and Hedging lines tabs (browser-safe, pure).
 *
 * Display only: the stored quantities and every calculation keep the rounding rules
 * (quantityDecimals 5, half up). The number of decimals is the organisation's
 * `quantity_display_decimals` parameter (default 3, kg to the gram).
 */
import { formatNumber } from '../ui/format';
import { add, amount, roundTo, sub, toDecimalString, type Amount } from '../units/decimal';

/** Quantities on the Pricing and Hedging lines tabs show this many decimals unless the organisation sets another. */
export const DEFAULT_QUANTITY_DECIMALS = 3;

/** A kg quantity for display: rounded half up to `decimals`, with thousands separators ("355,000.000"). */
export function displayQuantity(kg: string, decimals: number): string {
  return formatNumber(toDecimalString(roundTo(amount(kg), decimals), decimals));
}

/** What `displayQuantities` gives: one shown quantity per line, in order, and the shown total. */
export interface DisplayedQuantities {
  /** Plain decimal strings with exactly `decimals` decimals, one per line in the order given. */
  lines: string[];
  /** The sum of `lines`, exactly. */
  total: string;
}

/**
 * Rounds a list of kg quantities for display so that the shown lines add up exactly to the shown total.
 *
 * Lines are grouped by `group` (on the Hedging lines tab: the pricing line; without a group all lines
 * are one group). Each group's shown total is its exact sum rounded half up; every line of the group is
 * rounded half up, except the group's last line, which takes the remainder. E.g. 22 lines of
 * 16136.36364 / 16136.36363 kg (355,000 kg) at 3 decimals: 21 x 16136.364 + 16136.356 = 355000.000.
 * The overall total is the sum of the group totals. Exact decimals only, no floats.
 */
export function displayQuantities(
  lines: readonly { quantityKg: string; group?: string }[],
  decimals: number
): DisplayedQuantities {
  const lastOfGroup = new Map<string, number>();
  const exactSum = new Map<string, Amount>();
  lines.forEach((l, i) => {
    const g = l.group ?? '';
    lastOfGroup.set(g, i);
    exactSum.set(g, add(exactSum.get(g) ?? amount('0'), amount(l.quantityKg)));
  });
  const shownSoFar = new Map<string, Amount>();
  let total = amount('0');
  const shown = lines.map((l, i) => {
    const g = l.group ?? '';
    const before = shownSoFar.get(g) ?? amount('0');
    let value: Amount;
    if (lastOfGroup.get(g) === i) {
      const groupTotal = roundTo(exactSum.get(g) ?? amount('0'), decimals);
      value = sub(groupTotal, before);
      total = add(total, groupTotal);
    } else {
      value = roundTo(amount(l.quantityKg), decimals);
    }
    shownSoFar.set(g, add(before, value));
    return toDecimalString(value, decimals);
  });
  return { lines: shown, total: toDecimalString(total, decimals) };
}
