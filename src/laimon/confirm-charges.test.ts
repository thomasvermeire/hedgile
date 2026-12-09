import { describe, expect, it } from 'vitest';
import { chargeBasisOf, chargesToContract } from './confirm.server';

describe('draft charge lines become contract charges', () => {
  it('a deduction read as a negative unit cost is stored per WMT, DMT or lb of payable metal', () => {
    const charges = chargesToContract(
      [
        { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
        { name: 'Treatment', unitCost: '-35', unitBasis: 'DMT', currency: 'USD' },
        { name: 'Refining', unitCost: '-0.5', unitBasis: 'lb payable Ni', currency: '' },
      ],
      'USD'
    );
    expect(
      charges.map(({ amountPerWmt, unitBasis, element, currency }) => ({
        amountPerWmt,
        unitBasis,
        element,
        currency,
      }))
    ).toEqual([
      { amountPerWmt: '80', unitBasis: 'wmt', element: null, currency: 'USD' },
      { amountPerWmt: '35', unitBasis: 'dmt', element: null, currency: 'USD' },
      { amountPerWmt: '0.5', unitBasis: 'payable_lb', element: 'Ni', currency: 'USD' },
    ]);
  });

  it('a unit that is not WMT, DMT or lb of a metal, a positive cost and another currency are refused on their field', () => {
    expect(() =>
      chargesToContract([{ name: 'X', unitCost: '-1', unitBasis: 'barrel' }], 'USD')
    ).toThrow(/WMT, DMT or lb/);
    expect(() =>
      chargesToContract([{ name: 'X', unitCost: '5', unitBasis: 'WMT' }], 'USD')
    ).toThrow(/negative/);
    expect(() =>
      chargesToContract([{ name: 'X', unitCost: '-5', unitBasis: 'WMT', currency: 'EUR' }], 'USD')
    ).toThrow(/contract currency/);
  });

  it('reads the basis words', () => {
    expect(chargeBasisOf('wmt')).toEqual({ unitBasis: 'wmt', element: null });
    expect(chargeBasisOf('lb Co')).toEqual({ unitBasis: 'payable_lb', element: 'Co' });
    expect(chargeBasisOf('lbs payable ni')).toEqual({ unitBasis: 'payable_lb', element: 'Ni' });
    expect(chargeBasisOf('per tonne')).toBeNull();
  });
});
