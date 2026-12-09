/**
 * Payable metal of a contract item from the quantity basis it is stated in, and the tolerance range of an
 * exposure. Pure, exact decimals, rounded once at the end (5 decimals). Browser-safe.
 *
 * The rule (percentages are fractions here, e.g. 0.9 for 90 %; `water` is H2O on NWW):
 *   no basis set        unchanged: contained metal = WMT x (1 - H2O) x metal %, payable % is not applied
 *   wet_product (WMT)   payable metal = WMT x (1 - H2O) x metal % x payable %
 *   dry_product (DMT)   payable metal = DMT x metal % x payable %   (no moisture deduction; a metal %
 *                       on NWW is first taken to NDW: / (1 - H2O))
 *   contained_metal     for the element named by the basis: payable metal = contained kg x payable %.
 *                       Every other metal of the item is derived from that element through the typical
 *                       analysis: its kg = contained kg x (metal % / element %) on the same basis, and
 *                       the moisture only matters when the two percentages sit on different bases
 *                       (NDW vs NWW). Then x payable %.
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

export interface PayableMetalInput {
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
  /** Payable fraction of the metal (0.9). */
  payablePct: string | Amount;
}

const asAmount = (v: string | Amount): Amount => (typeof v === 'string' ? amount(v) : v);
const ONE = amount('1');

/** The kg of metal the item exposes before the payable %, exact; null when it cannot be derived. */
function metalKgExact(i: PayableMetalInput): Amount | null {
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

/** Payable metal in kg (5 decimals) for a basis; without a basis the contained metal, as before. Null when not derivable. */
export function payableMetalKg(i: PayableMetalInput): string | null {
  const kg = metalKgExact(i);
  if (kg === null) return null;
  const result = i.basis === null ? kg : mul(kg, asAmount(i.payablePct));
  return toDecimalString(roundQuantity(result), 5);
}

/** The formula text stored as provenance, naming the basis. */
export function basisFormula(
  basis: QuantityBasis | null,
  derivedFromElement?: string | null
): string {
  switch (basis) {
    case 'wet_product':
      return 'WMT × (1 − H2O%) × metal% × payable%';
    case 'dry_product':
      return 'DMT × metal% × payable%';
    case 'contained_metal':
      return derivedFromElement
        ? `contained ${derivedFromElement} × (metal% ÷ ${derivedFromElement}%) × payable%`
        : 'contained metal × payable%';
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
