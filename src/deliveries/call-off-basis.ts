/**
 * The quantity basis of a call-off and when it can differ from its contract item's. Pure, browser-safe.
 *
 * A call-off takes its item's basis by default. A different basis is allowed only when the quantity can be
 * converted, which needs figures of the item's quality (its typical analysis lines):
 *   - the item has a basis (with none, nothing can be converted from);
 *   - wet product <-> dry product: needs the item's moisture (an H2O line);
 *   - wet / dry product <-> contained metal of element E: needs E in the item's quality with a percentage
 *     above 0; moisture too (H2O) when E is stated on the other basis than the product (dry product with
 *     an NWW assay, wet product with an NDW assay);
 *   - contained metal E1 <-> contained metal E2: needs both elements above 0, and moisture when their
 *     bases differ.
 * Anything else is refused with a message naming what is missing.
 */
import type { QualityLine, QuantityBasis } from '../contracts/contracts';

export interface BasisChoice {
  basis: QuantityBasis | null;
  element: string | null;
}

export function sameBasis(a: BasisChoice, b: BasisChoice): boolean {
  return (
    a.basis === b.basis &&
    (a.basis !== 'contained_metal' || a.element?.toLowerCase() === b.element?.toLowerCase())
  );
}

export function basisText(b: BasisChoice): string {
  if (b.basis === 'wet_product') return 'wet product (WMT)';
  if (b.basis === 'dry_product') return 'dry product (DMT)';
  if (b.basis === 'contained_metal') return `contained ${b.element ?? 'metal'}`;
  return 'no basis';
}

const positive = (v: string) => Number(v) > 0;

/** Null when `want` can be converted to/from the item's `item` basis, else why not (a sentence). */
export function conversionProblem(
  item: BasisChoice,
  want: BasisChoice,
  quality: QualityLine[]
): string | null {
  if (sameBasis(item, want)) return null;
  if (item.basis === null) {
    return `The item states no quantity basis, so a quantity on ${basisText(want)} cannot be converted`;
  }
  if (want.basis === null) return null;
  const line = (el: string | null) =>
    el ? quality.find((q) => q.element.toLowerCase() === el.toLowerCase()) : undefined;
  const water = line('H2O');
  const needWater = (why: string) =>
    water && positive(water.percentage)
      ? null
      : `The item's quality has no moisture (H2O), which converting ${why} needs`;
  const needElement = (el: string | null) => {
    const l = line(el);
    return l && positive(l.percentage)
      ? null
      : `The item's quality has no ${el ?? 'element'}, which converting to or from contained metal needs`;
  };
  const wetDry = (b: QuantityBasis | null) => b === 'wet_product' || b === 'dry_product';
  if (wetDry(item.basis) && wetDry(want.basis)) {
    return needWater(`${basisText(item)} to ${basisText(want)}`);
  }
  if (item.basis === 'contained_metal' && want.basis === 'contained_metal') {
    return (
      needElement(item.element) ??
      needElement(want.element) ??
      (line(item.element)?.basis !== line(want.element)?.basis
        ? needWater(`${basisText(item)} to ${basisText(want)}`)
        : null)
    );
  }
  // One side is a product basis, the other contained metal.
  const metal = item.basis === 'contained_metal' ? item : want;
  const product = item.basis === 'contained_metal' ? want : item;
  const problem = needElement(metal.element);
  if (problem) return problem;
  const assayBasis = line(metal.element)?.basis;
  const productBasis = product.basis === 'wet_product' ? 'NWW' : 'NDW';
  return assayBasis !== productBasis ? needWater(`${basisText(item)} to ${basisText(want)}`) : null;
}

/** Short label for lists: WMT, DMT, Contained Ni, or an em dash when not stated. */
export function basisShort(b: BasisChoice): string {
  if (b.basis === 'wet_product') return 'WMT';
  if (b.basis === 'dry_product') return 'DMT';
  if (b.basis === 'contained_metal') return `Contained ${b.element ?? 'metal'}`;
  return '—';
}
