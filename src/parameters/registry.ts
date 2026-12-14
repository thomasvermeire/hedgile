import { z } from 'zod';
import { TIE_RULES, type TieRule } from '../units/decimal.js';

/** A percentage above 0 and up to 100, with at most two decimals. Accepts "5", "2.5" or 5. */
const tolerancePct = z
  .preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage with at most 2 decimals')
  )
  .transform(Number)
  .pipe(z.number().gt(0, 'Must be more than 0').max(100, 'Must be at most 100'));

/** A whole number of decimals from 0 to 8. Accepts "2" or 2. */
const decimals = z
  .preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z
      .string()
      .trim()
      .regex(/^[0-8]$/, 'Enter a whole number from 0 to 8')
  )
  .transform(Number);

/** A tolerance of 0 or more with at most 4 decimals, kept as exact decimal text. Accepts "0.01" or 0.01. */
const exactTolerance = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z
      .string()
      .trim()
      .regex(/^\d{1,9}(\.\d{1,4})?$/, 'Enter a number of 0 or more with at most 4 decimals')
      .refine((v) => Number(v) <= max, `Must be at most ${max}`)
      .transform((v) => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v))
  );

/**
 * Every organisation parameter, one entry each. To add a parameter, add an entry here:
 * the page, `getParameter`, `setParameter` and the history pick it up.
 */
export const parameterDefinitions = {
  three_way_match_tolerance_pct: {
    hint: 'Largest deviation the three-way match accepts.',
    label: 'Three-way-match tolerance',
    description:
      'The three-way match flags a field (quantity, assay, price, amount) when it deviates by more than this percentage.',
    unit: '%',
    schema: tolerancePct,
    default: 5,
  },
  receipt_deviation_threshold_pct: {
    hint: 'Goods receipt deviation that Laimon flags.',
    label: 'Goods receipt deviation threshold',
    description:
      'Laimon flags a goods receipt when the received product or metal quantity deviates from the contract by more than this percentage.',
    unit: '%',
    schema: tolerancePct,
    default: 10,
  },
  value_decimals: {
    hint: 'Decimals for values.',
    label: 'Decimals for values',
    description:
      'Values (money) are rounded to this many decimals, once, at the end of a calculation. Set in Settings > Units of measure.',
    unit: 'decimals',
    schema: decimals,
    default: 2,
  },
  quantity_decimals: {
    hint: 'Decimals for quantities.',
    label: 'Decimals for quantities',
    description:
      'Quantities are rounded to this many decimals, once, at the end of a calculation. Set in Settings > Units of measure.',
    unit: 'decimals',
    schema: decimals,
    default: 5,
  },
  rounding_tie: {
    hint: 'How a value exactly halfway is rounded.',
    label: 'Rounding of ties',
    description:
      'How a value exactly halfway is rounded: half_up (away from zero), half_even (to the even digit) or half_down (towards zero).',
    unit: '',
    schema: z.enum(TIE_RULES as [TieRule, ...TieRule[]], {
      error: 'Use half_up, half_even or half_down',
    }),
    default: 'half_up' as TieRule,
  },
  price_outlier_threshold_pct: {
    hint: 'Distance from the previous price that flags a new price.',
    label: 'Price outlier threshold',
    description:
      'Laimon flags a newly entered price when it is further than this percentage from the previous price of the reference; a flagged price stays out of valuation until it is accepted or corrected.',
    unit: '%',
    schema: tolerancePct,
    default: 10,
  },
  price_display_decimals: {
    hint: 'Decimals of the prices on the Pricing lines screen.',
    label: 'Price decimals on Pricing lines',
    description:
      'Prices on the Pricing lines screen are shown with this many decimals (USD/kg). Display only: it changes no calculation and is separate from the rounding rules in Settings > Units of measure.',
    unit: 'decimals',
    schema: decimals,
    default: 5,
  },
  quantity_display_decimals: {
    hint: 'Decimals of the kg quantities on the Pricing lines and Hedging lines tabs.',
    label: 'Quantity decimals on Pricing and Hedging lines',
    description:
      'Quantities in kg on the contract’s Pricing lines and Hedging lines tabs are shown with this many decimals (3 = to the gram). Display only: calculations keep the rounding rules in Settings > Units of measure; the shown hedging lines add up to the shown total, the last line takes the remainder.',
    unit: 'decimals',
    schema: decimals,
    default: 3,
  },
  invoice_recalc_amount_tolerance: {
    hint: 'Rounding tolerance of amounts when an invoice is recalculated from its own inputs.',
    label: 'Invoice recalculation tolerance (amounts)',
    description:
      'When Hedgile recalculates a printed invoice from its own inputs, an amount (payable amount, charge, penalty, total, provisional amount) that differs from the printed one by at most this much, in the invoice currency, counts as a match; more is highlighted.',
    unit: 'USD',
    schema: exactTolerance(1000000),
    default: '0.01',
  },
  invoice_recalc_quantity_tolerance_pct: {
    hint: 'Rounding tolerance of quantities when an invoice is recalculated from its own inputs.',
    label: 'Invoice recalculation tolerance (quantities)',
    description:
      'When Hedgile recalculates a printed invoice from its own inputs, a quantity (WMT, DMT, contained metal) that differs from the printed one by at most this percentage of the recalculated quantity counts as a match; more is highlighted.',
    unit: '%',
    schema: exactTolerance(100),
    default: '0.001',
  },
} as const;

export type ParameterKey = keyof typeof parameterDefinitions;
export type ParameterValue<K extends ParameterKey> = z.output<
  (typeof parameterDefinitions)[K]['schema']
>;

/** The rounding rules; they are edited in Settings > Units of measure, not on the Parameters page. */
export const unitRuleKeys: readonly ParameterKey[] = [
  'value_decimals',
  'quantity_decimals',
  'rounding_tie',
];

export const parameterKeys = Object.keys(parameterDefinitions) as ParameterKey[];

export function isParameterKey(key: string): key is ParameterKey {
  return Object.prototype.hasOwnProperty.call(parameterDefinitions, key);
}

/** Relative deviation, in percent, of `actual` from `expected`; see `exceedsTolerance`. */
export function deviationPct(expected: number, actual: number): number {
  if (expected === 0) return actual === 0 ? 0 : Infinity;
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

/**
 * Whether `actual` deviates from `expected` by MORE than `tolerancePct` percent.
 *
 * Formula: |actual - expected| / |expected| × 100 > tolerancePct.
 * Exactly at the tolerance is within it (not flagged). When `expected` is 0 the relative
 * deviation is undefined: equal values (0 and 0) are within tolerance, any other actual
 * value exceeds it. Pure; callers read the tolerance with `threeWayMatchTolerance`.
 */
export function exceedsTolerance(expected: number, actual: number, tolerancePct: number): boolean {
  return deviationPct(expected, actual) > tolerancePct;
}

/** One entry of a parameter's history (from the audit trail), newest first in lists. */
export interface ParameterChange {
  id: string;
  at: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  oldValue: unknown;
  newValue: unknown;
}
