/**
 * Contained metal of a contract item from the quantity basis it is stated in, and the tolerance range of an
 * exposure. Pure, exact decimals, rounded once at the end (5 decimals). Browser-safe.
 *
 * Metal pricing and hedging lines are on 100 % of the contained metal: neither the payable % nor the
 * provisional invoice % is applied here (the payable % is applied once, in the payable quantity of the
 * valuation, invoice and three-way match). Percentages are fractions (0.4 for 40 %); `water` is H2O on NWW.
 *   no basis set        WMT x (1 - H2O) x metal %
 *   wet_product (WMT)   WMT x (1 - H2O) x metal %
 *   dry_product (DMT)   DMT x metal %   (no moisture deduction; a metal % on NWW is first taken to NDW)
 *   contained_metal     for the element named by the basis: the contained kg as stated, used as is.
 *                       Every other metal of the item is derived from that element through the typical
 *                       analysis: contained kg x (metal % / element %) on the same basis (moisture only
 *                       matters when the two percentages sit on different bases).
 */
import {
  amount,
  div,
  mul,
  roundQuantity,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';

export type QuantityBasis = 'wet_product' | 'dry_product' | 'contained_metal';
type PercentBasis = 'NWW' | 'NDW';

export interface ContainedMetalInput {
  /** The item quantity in kg of what the basis says (product, dry product or contained metal). */
  quantityKg: string | Amount;
  basis: QuantityBasis | null;
  /** The element named by a contained-metal basis. */
  basisElement?: string | null;
  /** The element of the metal being worked out. */
  element: string;
  /** Typical analysis fractions. */
  waterPct: string | Amount;
  metalPct: string | Amount;
  metalBasis: PercentBasis;
  /** Typical analysis of the basis element (needed to derive another metal from it). */
  basisElementPct?: string | Amount | null;
  basisElementBasis?: PercentBasis | null;
}

const asAmount = (v: string | Amount): Amount => (typeof v === 'string' ? amount(v) : v);
const ONE = amount('1');

/** The contained kg of the metal, exact; null when it cannot be derived. */
function metalKgExact(i: ContainedMetalInput): Amount | null {
  const qty = asAmount(i.quantityKg);
  const dryFactor = sub(ONE, asAmount(i.waterPct));
  const metal = asAmount(i.metalPct);
  switch (i.basis) {
    case 'dry_product':
      // DMT: assays apply to the dry weight; an NWW assay is taken back to NDW first.
      return i.metalBasis === 'NWW' ? div(mul(qty, metal), dryFactor) : mul(qty, metal);
    case 'contained_metal': {
      if (i.basisElement && i.basisElement.toLowerCase() === i.element.toLowerCase()) return qty;
      const own = i.basisElementPct == null ? null : asAmount(i.basisElementPct);
      if (!own || own.num === 0n) return null;
      const ownBasis = i.basisElementBasis ?? 'NDW';
      let ratio = div(metal, own);
      // Different bases: NWW% = NDW% x (1 - H2O).
      if (ownBasis === 'NDW' && i.metalBasis === 'NWW') ratio = mul(ratio, dryFactor);
      if (ownBasis === 'NWW' && i.metalBasis === 'NDW') ratio = div(ratio, dryFactor);
      return mul(qty, ratio);
    }
    default:
      // wet product, and the unchanged rule of a contract without a basis.
      return mul(i.metalBasis === 'NWW' ? qty : mul(qty, dryFactor), metal);
  }
}

/** Contained metal in kg (5 decimals), 100 %: no payable %. Null when it cannot be derived. */
export function containedMetalKg(i: ContainedMetalInput): string | null {
  const kg = metalKgExact(i);
  return kg === null ? null : toDecimalString(roundQuantity(kg), 5);
}

/** The formula text stored as provenance, naming the basis (no payable %). */
export function basisFormula(
  basis: QuantityBasis | null,
  derivedFromElement?: string | null
): string {
  switch (basis) {
    case 'wet_product':
      return 'WMT × (1 − H2O%) × metal%';
    case 'dry_product':
      return 'DMT × metal%';
    case 'contained_metal':
      return derivedFromElement
        ? `contained ${derivedFromElement} × (metal% ÷ ${derivedFromElement}%)`
        : 'contained metal';
    default:
      return 'quantity × (1 − H2O%) × metal%';
  }
}

export interface ExposureRange {
  expectedKg: string;
  minKg: string;
  maxKg: string;
  /** The tolerance used; null / 0 give min = max = expected. */
  tolerancePct: string | null;
}

/** Min and max exposure: expected x (1 -/+ tolerance %), rounded once at the end. */
export function exposureRange(expectedKg: string, tolerancePct: string | null): ExposureRange {
  const expected = amount(expectedKg);
  const rounded = (a: Amount) => toDecimalString(roundQuantity(a), 5);
  const tol =
    tolerancePct && /[1-9]/.test(tolerancePct) ? div(amount(tolerancePct), amount('100')) : null;
  if (!tol) {
    const same = rounded(expected);
    return { expectedKg: same, minKg: same, maxKg: same, tolerancePct };
  }
  return {
    expectedKg: rounded(expected),
    minKg: rounded(mul(expected, sub(ONE, tol))),
    maxKg: rounded(mul(expected, sub(ONE, mul(tol, amount('-1'))))),
    tolerancePct,
  };
}

/** One row of the exposure view: a pricing line's expected payable metal with its tolerance range. */
export interface ExposureRow extends ExposureRange {
  pricingLineId: string;
  contractId: string;
  contractNumber: string;
  metal: string;
  side: 'buy' | 'sell';
}
