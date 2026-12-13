/**
 * The Contractual analysis: the quality table a contract item is bought or sold on, with a minimum
 * and / or a maximum per element, moisture (H2O, on the wet basis) included. It is the type of
 * analysis the lot quality check compares TA / PA / FA with. Browser-safe and pure.
 *
 * It has no table of its own: it is the min / max columns (and the stated value, `contractual_pct`)
 * of `contract_item_quality`, one line per element, so a contract item holds exactly one. It is also
 * the quality stage CA (between TA and PA): `contractualStageValues` gives it one value per element.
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
  /** The figure the contract states for the element (guaranteed or typical); null when it states none. */
  valuePct: string | null;
  minPct: string | null;
  maxPct: string | null;
}

/** The lines of an item's Contractual analysis: those with a limit, moisture first. */
export function contractualAnalysis(quality: readonly QualityLine[]): ContractualLine[] {
  const lines = quality
    .filter(
      (q) =>
        (q.minPct ?? null) !== null ||
        (q.maxPct ?? null) !== null ||
        (q.contractualPct ?? null) !== null
    )
    .map((q) => ({
      element: q.element,
      basis: q.basis,
      typicalPct: q.percentage,
      valuePct: q.contractualPct ?? null,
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

/** What kind of element a stage value is for: a payable metal, an impurity or moisture. */
export type ElementKind = 'payable' | 'impurity' | 'moisture';

/** Where the CA value of an element comes from. */
export type ValueSource = 'stated' | 'min' | 'max';

export interface ContractualValue {
  element: string;
  basis: string;
  kind: ElementKind;
  /** The one value the stage gives for the element; null when the contract holds no figure for it. */
  valuePct: string | null;
  source: ValueSource | null;
}

/**
 * The Contractual analysis as a quality stage (CA): one value per element, in the order of the
 * analysis. The contract's stated value stands where it has one; otherwise the cautious bound:
 * the minimum for a payable metal (less metal), the maximum for an impurity and for moisture (more
 * is worse). If the cautious bound is missing the other bound stands in; with none, no value.
 * Impurities are included, so a penalty engine can read them (none is built yet).
 * `payable` holds the element symbols the item pays for (its pricing conditions' metals).
 */
export function contractualStageValues(
  quality: readonly QualityLine[],
  payable: ReadonlySet<string>
): ContractualValue[] {
  const payableLower = new Set([...payable].map((p) => p.toLowerCase()));
  return contractualAnalysis(quality).map((line) => {
    const kind: ElementKind =
      line.element === MOISTURE
        ? 'moisture'
        : payableLower.has(line.element.toLowerCase())
          ? 'payable'
          : 'impurity';
    const [first, second]: [ValueSource, ValueSource] =
      kind === 'payable' ? ['min', 'max'] : ['max', 'min'];
    const bound = (which: ValueSource) => (which === 'min' ? line.minPct : line.maxPct);
    const cautious = bound(first) !== null ? first : bound(second) !== null ? second : null;
    const valuePct =
      line.valuePct !== null ? line.valuePct : cautious ? (bound(cautious) ?? null) : null;
    return {
      element: line.element,
      basis: line.basis,
      kind,
      valuePct,
      source: line.valuePct !== null ? 'stated' : cautious,
    };
  });
}
