/**
 * The Contractual analysis: the quality table a contract item is bought or sold on, with a minimum
 * and / or a maximum per element, moisture (H2O, on the wet basis) included. It is the type of
 * analysis the lot quality check compares TA / PA / FA with. Browser-safe and pure.
 *
 * It is not a quality stage (a lot never gets one) and has no table of its own: it is the min / max
 * columns of `contract_item_quality`, one line per element, so a contract item holds exactly one.
 */
import type { QualityLine } from '../contracts/contracts.js';

/** The name the analysis type goes by on screens. */
export const CONTRACTUAL_ANALYSIS = 'Contractual';

/** Moisture is stored like an element, under this symbol, on the wet basis (NWW). */
export const MOISTURE = 'H2O';
export const MOISTURE_BASIS = 'NWW';

export interface ContractualLine {
  element: string;
  basis: string;
  /** The contract's typical value of the element. */
  typicalPct: string | null;
  minPct: string | null;
  maxPct: string | null;
}

/** The lines of an item's Contractual analysis: those with a limit, moisture first. */
export function contractualAnalysis(quality: readonly QualityLine[]): ContractualLine[] {
  const lines = quality
    .filter((q) => (q.minPct ?? null) !== null || (q.maxPct ?? null) !== null)
    .map((q) => ({
      element: q.element,
      basis: q.basis,
      typicalPct: q.percentage,
      minPct: q.minPct ?? null,
      maxPct: q.maxPct ?? null,
    }));
  return [
    ...lines.filter((l) => l.element === MOISTURE),
    ...lines.filter((l) => l.element !== MOISTURE),
  ];
}

/** Every line of the item's quality table as a limit (no min and no max: "no limit"). */
export function contractualLimits(quality: readonly QualityLine[]) {
  return quality.map((q) => ({
    element: q.element,
    basis: q.basis,
    minPct: q.minPct ?? null,
    maxPct: q.maxPct ?? null,
  }));
}

/** A moisture line has to be on the wet basis: that is how a lot's H2O % is stated. */
export function moistureBasisProblem(line: { element: string; basis: string }): string | null {
  return line.element === MOISTURE && line.basis !== MOISTURE_BASIS
    ? 'Moisture (H2O) is stated on the wet basis (NWW)'
    : null;
}
