import { describe, expect, it } from 'vitest';
import {
  amountOf,
  chargeSentence,
  chargeTotals,
  effectOf,
  signedCost,
  totalText,
} from './charge-sentence';

describe('charge sentences', () => {
  it('E AC2: a negative cost is a deduction and a positive one an addition', () => {
    expect(effectOf('-35')).toBe('deduct');
    expect(effectOf('12.5')).toBe('add');
    expect(effectOf('+12.5')).toBe('add');
    expect(effectOf('')).toBe('');
    expect(effectOf('abc')).toBe('');
  });

  it('E AC2: the amount is the size without the sign, with at least two decimals', () => {
    expect(amountOf('-35')).toBe('35.00');
    expect(amountOf('12.5')).toBe('12.50');
    expect(amountOf('0.125')).toBe('0.125');
    expect(amountOf('abc')).toBe('abc');
    expect(amountOf(undefined)).toBe('');
  });

  it('E AC2: the signed cost posted for an effect and an amount, blank stays blank', () => {
    expect(signedCost('deduct', '35')).toBe('-35');
    expect(signedCost('add', '35')).toBe('35');
    expect(signedCost('deduct', '-35')).toBe('-35');
    expect(signedCost('deduct', '  ')).toBe('');
  });

  it('E AC3: the sentence reads "deduct 35.00 USD per WMT" and leaves out what is not filled in', () => {
    expect(chargeSentence({ effect: 'deduct', amount: '35', currency: 'USD', basis: 'WMT' })).toBe(
      'deduct 35.00 USD per WMT'
    );
    expect(chargeSentence({ effect: 'add', amount: '1.5', currency: '', basis: 'lb Ni' })).toBe(
      'add 1.50 per lb Ni'
    );
    expect(chargeSentence({ effect: 'deduct', amount: '', currency: 'USD', basis: 'WMT' })).toBe(
      ''
    );
  });

  it('E AC4: totals are exact, per basis and currency, and additions count against deductions', () => {
    const totals = chargeTotals([
      { unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { unitCost: '-35.10', unitBasis: 'wmt', currency: 'USD' },
      { unitCost: '20', unitBasis: 'WMT', currency: 'USD' },
      { unitCost: '-1.25', unitBasis: 'lb Ni', currency: 'USD' },
      { unitCost: 'x', unitBasis: 'WMT', currency: 'USD' },
    ]);
    expect(totals.map(totalText)).toEqual([
      'Total deductions per WMT: 95.10 USD',
      'Total deductions per lb Ni: 1.25 USD',
    ]);
    expect(
      totalText(chargeTotals([{ unitCost: '10', unitBasis: 'DMT', currency: 'USD' }])[0]!)
    ).toBe('Total additions per DMT: 10.00 USD');
    expect(chargeTotals([])).toEqual([]);
  });
});
