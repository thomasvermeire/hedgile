/**
 * The impurity penalty schedule of a contract (browser-safe): one row per deleterious element, or per
 * element sum such as Pb+Zn, with a free limit, a step and a rate per step above it, an optional
 * rejection limit and an optional cap. This only registers the clause; no penalty is calculated here.
 * Every number is a decimal string.
 */
export const penaltyUnits = ['pct', 'ppm', 'g_per_dmt'] as const;
export type PenaltyUnit = (typeof penaltyUnits)[number];

export const penaltyUnitLabels: Record<PenaltyUnit, string> = {
  pct: '%',
  ppm: 'ppm',
  g_per_dmt: 'g/dmt',
};

export const penaltyRateBases = ['dmt', 'wmt'] as const;
export type PenaltyRateBasis = (typeof penaltyRateBases)[number];

export const penaltyRateBasisLabels: Record<PenaltyRateBasis, string> = {
  dmt: 'per dmt',
  wmt: 'per wmt',
};

export interface PenaltyTerms {
  /** Element symbols joined by '+': "As", "Pb+Zn". */
  elements: string;
  unit: PenaltyUnit;
  /** Nothing is charged up to this content. */
  freeLimit: string;
  /** Every step above the free limit costs `ratePerStep`. */
  step: string;
  ratePerStep: string;
  rateBasis: PenaltyRateBasis;
  /** Above this content the buyer may reject; null when the contract has none. */
  rejectionLimit: string | null;
  /** Part of a step is charged pro rata (otherwise only whole steps). */
  proRata: boolean;
  /** The most the penalty can come to per unit of the basis; null for no cap. */
  cap: string | null;
}

/** A stored penalty row. */
export interface Penalty extends PenaltyTerms {
  /** 1, 2, ... in the order the contract lists them; provenance is `penalty:<lineNo>`. */
  lineNo: number;
  /** The item (its line number) the row is for; null when it applies to the whole contract. */
  itemLineNo: number | null;
  currency: string;
}

/** The provenance field of a row (the rate per step). */
export const penaltyField = (lineNo: number): string => `penalty:${lineNo}`;

/** "pb + zn" / "Pb,Zn" -> "Pb+Zn"; null when a part is not an element symbol. */
export function normaliseElements(text: string): string | null {
  const parts = text
    .split(/[+,&/]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const symbols: string[] = [];
  for (const p of parts) {
    if (!/^[A-Za-z]{1,2}$/.test(p)) return null;
    const symbol = p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
    if (symbols.includes(symbol)) return null;
    symbols.push(symbol);
  }
  return symbols.join('+');
}

/** "%" / "percent" / "ppm" / "g/dmt" -> the unit id; null when it is none of them. */
export function penaltyUnitOf(text: string): PenaltyUnit | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '');
  if (t === '%' || t === 'pct' || t === 'percent') return 'pct';
  if (t === 'ppm') return 'ppm';
  if (t === 'g/dmt' || t === 'g_per_dmt' || t === 'gpdmt') return 'g_per_dmt';
  return null;
}

/** "per dmt" / "dmt" / "wmt" -> the basis id; null when it is neither. */
export function penaltyRateBasisOf(text: string): PenaltyRateBasis | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/^per\s+/, '');
  return t === 'dmt' || t === 'wmt' ? t : null;
}

/** One line of the schedule in words: "As: 0.20 % free, then 3.00 USD per 0.10 % above (reject above 0.50 %)". */
export function penaltySentence(p: PenaltyTerms & { currency: string }): string {
  const unit = penaltyUnitLabels[p.unit];
  return [
    `${p.elements}: ${p.freeLimit} ${unit} free, then ${p.ratePerStep} ${p.currency} per ${p.step} ${unit} above`,
    `${penaltyRateBasisLabels[p.rateBasis]}${p.proRata ? ', pro rata' : ''}`,
    ...(p.cap ? [`capped at ${p.cap} ${p.currency}`] : []),
    ...(p.rejectionLimit ? [`reject above ${p.rejectionLimit} ${unit}`] : []),
  ].join(', ');
}
