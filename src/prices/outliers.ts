/**
 * The price outlier rule, pure and browser-safe: a new price is flagged when it is strictly further
 * than the threshold (in percent, either direction) from the previous price of its reference. The
 * rule decides; Laimon only explains. Exact decimals, same strict "more than" rule as the
 * three-way match.
 */
import { deviationText, exceeds, formatDeviation } from '../checks/deviation.js';
import { amount } from '../units/decimal.js';

export type ReviewStatus = 'none' | 'flagged' | 'accepted' | 'corrected';

export interface OutlierCheck {
  flagged: boolean;
  /** Signed deviation from the previous price in percent, 5 decimals; null without a previous price. */
  deviationPct: string | null;
}

/**
 * Whether `newKg` is more than `thresholdPct` away from `previousKg` (both USD per kg, exact
 * decimal strings). No previous price: nothing to compare with, not flagged.
 */
export function checkOutlier(
  previousKg: string | null,
  newKg: string,
  thresholdPct: number
): OutlierCheck {
  if (previousKg === null) return { flagged: false, deviationPct: null };
  const previous = amount(previousKg);
  const next = amount(newKg);
  return {
    flagged: exceeds(previous, next, amount(String(thresholdPct))),
    deviationPct: deviationText(previous, next),
  };
}

export interface OutlierFacts {
  referenceName: string;
  date: string;
  /** In the reference's unit, as shown to people (e.g. `11500.25`). */
  value: string;
  previousDate: string;
  previousValue: string;
  unitLabel: string;
  deviationPct: string | null;
  thresholdPct: number;
}

/** What Hedgile itself says about a flagged price: stands when Laimon is off or cannot answer. */
export function ruleExplanation(f: OutlierFacts): string {
  const direction = f.deviationPct !== null && f.deviationPct.startsWith('-') ? 'lower' : 'higher';
  return (
    `${f.referenceName} on ${f.date}: ${f.value} ${f.unitLabel} is ${formatDeviation(f.deviationPct)} ` +
    `(${direction}) against the previous price of ${f.previousValue} ${f.unitLabel} on ${f.previousDate}, ` +
    `more than the ${f.thresholdPct}% threshold. Check the figure against the publisher (a typing error, ` +
    `a wrong unit or a misplaced decimal point are the usual causes), then accept it or correct it. ` +
    `Until then it is left out of valuation.`
  );
}

/** The question put to Laimon: the figures come from the rule, Laimon only explains them. */
export function explanationPrompt(f: OutlierFacts): string {
  return [
    `A newly entered price of ${f.referenceName} is flagged as an outlier.`,
    `Previous price: ${f.previousValue} ${f.unitLabel} on ${f.previousDate}. New price: ${f.value} ${f.unitLabel} on ${f.date}. ` +
      `Deviation ${formatDeviation(f.deviationPct)}, threshold ${f.thresholdPct}%.`,
    'In two sentences, explain to a metal trader what the deviation means and what to check before accepting the price (typing error, unit, decimal point, a real market move).',
    'Use only the figures above; do not invent causes as facts, and do not state other figures.',
  ].join('\n');
}
