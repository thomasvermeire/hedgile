import { describe, expect, it } from 'vitest';
import { checkAgainstLimits, checkElement, isProblem } from './spec';

const ni = { element: 'Ni', basis: 'NDW', minPct: '38', maxPct: '42' };

describe('checkElement', () => {
  it('is within at either limit (inclusive) and between them', () => {
    for (const pct of ['38', '40', '42']) {
      expect(checkElement(ni, { percentage: pct, basis: 'NDW' }).status).toBe('within');
    }
  });

  it('is below the minimum and above the maximum, exactly', () => {
    expect(checkElement(ni, { percentage: '37.99999', basis: 'NDW' }).status).toBe('below_min');
    expect(checkElement(ni, { percentage: '42.00001', basis: 'NDW' }).status).toBe('above_max');
  });

  it('checks only the limit that is set', () => {
    const maxOnly = { element: 'H2O', basis: 'NWW', minPct: null, maxPct: '50' };
    expect(checkElement(maxOnly, { percentage: '0', basis: 'NWW' }).status).toBe('within');
    expect(checkElement(maxOnly, { percentage: '50.5', basis: 'NWW' }).status).toBe('above_max');
    const minOnly = { element: 'Ni', basis: 'NDW', minPct: '38', maxPct: null };
    expect(checkElement(minOnly, { percentage: '99', basis: 'NDW' }).status).toBe('within');
  });

  it('says so when there is no limit, no analysed value, or another basis', () => {
    const none = { element: 'Zn', basis: 'NDW', minPct: null, maxPct: null };
    expect(checkElement(none, { percentage: '5', basis: 'NDW' }).status).toBe('no_limit');
    expect(checkElement(ni, undefined).status).toBe('not_analysed');
    expect(checkElement(ni, { percentage: '40', basis: 'NWW' }).status).toBe('basis_differs');
  });

  it('only a value outside the limits is a problem', () => {
    expect(isProblem('below_min')).toBe(true);
    expect(isProblem('above_max')).toBe(true);
    for (const status of ['within', 'no_limit', 'not_analysed', 'basis_differs'] as const) {
      expect(isProblem(status)).toBe(false);
    }
  });
});

describe('checkAgainstLimits', () => {
  it('gives one line per contract element, in the contract order', () => {
    const lines = checkAgainstLimits(
      [ni, { element: 'Co', basis: 'NDW', minPct: '2', maxPct: '5' }],
      [
        { element: 'Co', percentage: '2.5', basis: 'NDW' },
        { element: 'Ni', percentage: '38.7', basis: 'NDW' },
        { element: 'Fe', percentage: '9', basis: 'NDW' },
      ]
    );
    expect(lines.map((l) => [l.element, l.status])).toEqual([
      ['Ni', 'within'],
      ['Co', 'within'],
    ]);
  });
});
