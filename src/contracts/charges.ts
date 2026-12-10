import { add, amount, div, mul, sub, type Amount } from '../units/decimal.js';
import { convert } from '../units/units.js';

/**
 * Contract charges: one calculation for the provisional invoice, the final invoice, the three-way
 * match and the value snapshots. A charge is a unit cost applied to a quantity chosen by its basis.
 *
 * Sign convention: the unit cost is a positive number and `direction` says what happens to it:
 * 'deduct' (the default, 80 is -80 per unit on the invoice) or 'add' (80 is +80 per unit). The field is
 * still called `amountPerWmt` for backward compatibility; it is the cost per unit of the basis.
 * `chargeAmount` returns the amount that is DEDUCTED, so an added charge comes back negative and every
 * caller's "value - charges" adds it.
 */
export const chargeBases = ['wmt', 'dmt', 'payable_lb'] as const;
export type ChargeBasis = (typeof chargeBases)[number];

export const chargeDirections = ['deduct', 'add'] as const;
export type ChargeDirection = (typeof chargeDirections)[number];

export const chargeDirectionLabels: Record<ChargeDirection, string> = {
  deduct: 'Deduct',
  add: 'Add',
};

export const chargeBasisLabels: Record<ChargeBasis, string> = {
  wmt: 'per WMT',
  dmt: 'per DMT',
  payable_lb: 'per lb payable',
};

export interface ChargeTerms {
  code: string;
  /** The cost per unit of the basis, a positive number. */
  amountPerWmt: string;
  unitBasis?: ChargeBasis | undefined;
  /** Deducted from (default) or added to the price. */
  direction?: ChargeDirection | undefined;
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

/** The unit cost as it acts on the price: "-80" for a deducted charge of 80, "80" for an added one. */
export function signedUnitCost(charge: Pick<ChargeTerms, 'amountPerWmt' | 'direction'>): string {
  const cost = charge.amountPerWmt.replace(/^[-+]/, '');
  return (charge.direction ?? 'deduct') === 'add' || Number(cost) === 0 ? cost : `-${cost}`;
}

/**
 * The exact (unrounded) amount DEDUCTED for one charge: quantity x unit cost, negative when the
 * charge is added to the price. Per WMT uses NWW, per DMT NDW
 * (kg / 1000), per lb payable the payable kg of the element converted to lb with the app's factor.
 * Null when the quantity is unknown (the element is not known).
 */
export function chargeAmount(charge: ChargeTerms, q: ChargeQuantities): Amount | null {
  const unit = amount(charge.amountPerWmt);
  const cost = (charge.direction ?? 'deduct') === 'add' ? sub(amount('0'), unit) : unit;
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
