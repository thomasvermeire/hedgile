import { describe, expect, it } from 'vitest';
import { checkOutlier, ruleExplanation } from './outliers';

describe('price outlier rule', () => {
  it('AC1: a price strictly further than the threshold from the previous one is flagged, up or down', () => {
    expect(checkOutlier('11.1', '12.5', 10)).toEqual({ flagged: true, deviationPct: '12.61261' });
    expect(checkOutlier('11.1', '9.9', 10)).toEqual({ flagged: true, deviationPct: '-10.81081' });
  });

  it('AC1: exactly at the threshold passes, a hair above is flagged (exact decimals)', () => {
    expect(checkOutlier('10', '11', 10)).toEqual({ flagged: false, deviationPct: '10.00000' });
    expect(checkOutlier('10', '9', 10).flagged).toBe(false);
    expect(checkOutlier('10', '11.000000000001', 10).flagged).toBe(true);
    expect(checkOutlier('10', '12.5', 25).flagged).toBe(false);
    expect(checkOutlier('10', '12.5', 24.99).flagged).toBe(true);
  });

  it('AC1: without a previous price there is nothing to compare with', () => {
    expect(checkOutlier(null, '999', 10)).toEqual({ flagged: false, deviationPct: null });
  });

  it('AC1: the rule-based explanation names both prices, the deviation and the threshold', () => {
    const text = ruleExplanation({
      referenceName: 'LME Nickel Cash Settlement',
      date: '2019-01-02',
      value: '13000.00',
      previousDate: '2018-12-31',
      previousValue: '11100.00',
      unitLabel: 'USD/t',
      deviationPct: '17.11712',
      thresholdPct: 10,
    });
    expect(text).toContain('13000.00 USD/t');
    expect(text).toContain('+17.1%');
    expect(text).toContain('11100.00 USD/t on 2018-12-31');
    expect(text).toContain('10% threshold');
    expect(text).toContain('left out of valuation');
  });
});
