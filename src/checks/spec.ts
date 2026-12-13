/**
 * A lot's analysis against the contract quality limits (min / max per element). Pure and
 * browser-safe; the data access is in spec.server.ts.
 */
import { amount } from '../units/decimal.js';
import { compare } from './deviation.js';

export type SpecStatus =
  | 'within'
  | 'below_min'
  | 'above_max'
  /** The contract gives the element no limit. */
  | 'no_limit'
  /** The analysis has no value for an element the contract limits. */
  | 'not_analysed'
  /** The analysis states the element on another basis (NWW / NDW) than the contract. */
  | 'basis_differs';

export interface SpecLimit {
  element: string;
  basis: string;
  minPct: string | null;
  maxPct: string | null;
}

export interface SpecLine extends SpecLimit {
  /** The analysed percentage (null when the analysis has none). */
  actualPct: string | null;
  actualBasis: string | null;
  status: SpecStatus;
}

/** Compare one analysed element with the contract's limits for it (inclusive: at a limit is within). */
export function checkElement(
  limit: SpecLimit,
  actual: { percentage: string; basis: string } | undefined
): SpecLine {
  const base = {
    ...limit,
    actualPct: actual?.percentage ?? null,
    actualBasis: actual?.basis ?? null,
  };
  const limited = limit.minPct !== null || limit.maxPct !== null;
  if (!limited) return { ...base, status: 'no_limit' };
  if (!actual) return { ...base, status: 'not_analysed' };
  if (actual.basis !== limit.basis) return { ...base, status: 'basis_differs' };
  const value = amount(actual.percentage);
  if (limit.minPct !== null && compare(value, amount(limit.minPct)) < 0) {
    return { ...base, status: 'below_min' };
  }
  if (limit.maxPct !== null && compare(value, amount(limit.maxPct)) > 0) {
    return { ...base, status: 'above_max' };
  }
  return { ...base, status: 'within' };
}

/** Every element of the contract's quality table compared with the analysis. */
export function checkAgainstLimits(
  limits: readonly SpecLimit[],
  analysed: readonly { element: string; percentage: string; basis: string }[]
): SpecLine[] {
  return limits.map((limit) =>
    checkElement(
      limit,
      analysed.find((a) => a.element === limit.element)
    )
  );
}

/** A line the user has to look at: outside the limits, or limited but not comparable. */
export function isProblem(status: SpecStatus): boolean {
  return status === 'below_min' || status === 'above_max';
}

export const specStatusLabels: Record<SpecStatus, string> = {
  within: 'Within spec',
  below_min: 'Below minimum',
  above_max: 'Above maximum',
  no_limit: 'No limit',
  not_analysed: 'Not analysed',
  basis_differs: 'Other basis',
};

export interface LotSpecCheck {
  lotId: string;
  lotNumber: string;
  deliveryId: string;
  deliveryNumber: string;
  /** Where the compared quality comes from: the stage code, or "none". */
  stageCode: string | null;
  source: 'analysis' | 'contractual' | 'typical' | 'none';
  lines: SpecLine[];
  /** True when no line is outside its limits. */
  withinSpec: boolean;
}

export interface ContractSpecCheck {
  contractId: string;
  lots: LotSpecCheck[];
  /** How many lots have at least one element outside its limits. */
  outOfSpecLots: number;
}
