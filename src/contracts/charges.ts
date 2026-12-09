import { add, amount, div, mul, type Amount } from '../units/decimal.js';
import { convert } from '../units/units.js';

/**
 * Contract charges: one calculation for the provisional invoice, the final invoice, the three-way
 * match and the value snapshots. A charge is a unit cost applied to a quantity chosen by its basis.
 *
 * Sign convention: the unit cost is a positive number that is DEDUCTED (80 is -80 per unit on the
 * invoice). The field is still called `amountPerWmt` for backward compatibility; it is the cost per
 * unit of the basis.
 */
export const chargeBases = ['wmt', 'dmt', 'payable_lb'] as const;
export type ChargeBasis = (typeof chargeBases)[number];

export const chargeBasisLabels: Record<ChargeBasis, string> = {
  wmt: 'per WMT',
  dmt: 'per DMT',
  payable_lb: 'per lb payable',
};

export interface ChargeTerms {
  code: string;
  /** The cost per unit of the basis, deducted. */
  amountPerWmt: string;
  unitBasis?: ChargeBasis | undefined;
  /** The element of a per-lb-payable charge. */
  element?: string | null | undefined;
}

/** The quantities a charge can be applied to. */
export interface ChargeQuantities {
  nwwKg: Amount;
  ndwKg: Amount;
  /** Payable kg of an element (NDW x assay x payable %); null when the element is not known. */
  payableKg: (element: string) => Amount | null;
}

/** "per WMT", "per DMT", "per lb payable Ni". */
export function chargeBasisText(charge: Pick<ChargeTerms, 'unitBasis' | 'element'>): string {
  const basis = charge.unitBasis ?? 'wmt';
  return basis === 'payable_lb'
    ? `per lb payable ${charge.element ?? ''}`.trim()
    : chargeBasisLabels[basis];
}

/** The quantity a charge is applied to, for provenance. */
export function chargeQuantityName(charge: Pick<ChargeTerms, 'unitBasis' | 'element'>): string {
  const basis = charge.unitBasis ?? 'wmt';
  if (basis === 'dmt') return 'NDW in DMT';
  if (basis === 'payable_lb') return `payable ${charge.element ?? ''} in lb`;
  return 'NWW in WMT';
}

/**
 * The exact (unrounded) amount of one charge: quantity x unit cost. Per WMT uses NWW, per DMT NDW
 * (kg / 1000), per lb payable the payable kg of the element converted to lb with the app's factor.
 * Null when the quantity is unknown (the element is not known).
 */
export function chargeAmount(charge: ChargeTerms, q: ChargeQuantities): Amount | null {
  const cost = amount(charge.amountPerWmt);
  switch (charge.unitBasis ?? 'wmt') {
    case 'wmt':
      return mul(div(q.nwwKg, amount('1000')), cost);
    case 'dmt':
      return mul(div(q.ndwKg, amount('1000')), cost);
    case 'payable_lb': {
      const kg = charge.element ? q.payableKg(charge.element) : null;
      return kg === null ? null : mul(convert(kg, 'kg', 'lb'), cost);
    }
  }
}

/** The sum of charge amounts (callers round each charge first); null if any is unknown. */
export function sumCharges(amounts: (Amount | null)[]): Amount | null {
  let total = amount('0');
  for (const a of amounts) {
    if (a === null) return null;
    total = add(total, a);
  }
  return total;
}
