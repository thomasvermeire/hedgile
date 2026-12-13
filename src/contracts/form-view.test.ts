import { describe, expect, it } from 'vitest';
import {
  errorTab,
  pricingRowRule,
  pricingRowTitle,
  qpFieldsUsed,
  sentIndex,
  tabsWithErrors,
} from './form-view';

describe('contract form view', () => {
  it('AC7: maps each server field error to its tab', () => {
    expect(errorTab('partnerId')).toBe('details');
    expect(errorTab('endDate')).toBe('details');
    expect(errorTab('postingDate')).toBe('details');
    expect(errorTab('items')).toBe('item');
    expect(errorTab('items.0.quantity')).toBe('item');
    expect(errorTab('items.0.quality.1.minPct')).toBe('item');
    expect(errorTab('items.0.pricing')).toBe('pricing-conditions');
    expect(errorTab('items.0.pricing.2.qpN')).toBe('pricing-conditions');
    expect(errorTab('charges')).toBe('charges');
    expect(errorTab('charges.0.code')).toBe('charges');
    expect(errorTab('containerLimits.1.maxWmt')).toBe('charges');
  });

  it('AC7: lists the tabs that have an error, ignoring empty messages', () => {
    expect(
      [...tabsWithErrors({ endDate: 'x', 'charges.0.code': 'y', currency: '' })].sort()
    ).toEqual(['charges', 'details']);
    expect(tabsWithErrors({}).size).toBe(0);
  });

  it('AC5: names a row after its metal and reference, never by a number', () => {
    expect(pricingRowTitle({ metal: 'Nickel', name: 'LME Nickel Cash' })).toBe(
      'Nickel · LME Nickel Cash'
    );
    expect(pricingRowTitle(null)).toBe('Choose a reference');
  });

  it('AC4: says the rule in words and which fields the rule uses', () => {
    const base = { qpN: '', qpOffset: '', qpMonth: '' };
    expect(pricingRowRule({ ...base, qpRule: 'spot' })).toBe('Spot');
    expect(
      pricingRowRule({ qpRule: 'first_n_business_days', qpN: '10', qpOffset: '1', qpMonth: '' })
    ).toBe('First 10 business days of M+1');
    expect(pricingRowRule({ ...base, qpRule: 'month_average' })).toBe('Average of M');
    expect(pricingRowRule({ ...base, qpRule: 'fixed_month', qpMonth: '2019-03' })).toBe(
      'Fixed month 2019-03'
    );
    expect(qpFieldsUsed('spot')).toEqual({ n: false, offset: false, month: false });
    expect(qpFieldsUsed('month_average')).toEqual({ n: false, offset: true, month: true });
    // AC1 (bug 6b1f1136): a month average of a stated month reads as that month
    expect(pricingRowRule({ ...base, qpRule: 'month_average', qpMonth: '2019-04' })).toBe(
      'Average of 2019-04'
    );
  });

  it('AC6: a row that is left blank is not sent, so the sent index skips it', () => {
    const blank = [false, true, false];
    expect(sentIndex(blank, 0)).toBe(0);
    expect(sentIndex(blank, 1)).toBeNull();
    expect(sentIndex(blank, 2)).toBe(1);
  });
});
