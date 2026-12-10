import { describe, expect, it } from 'vitest';
import { qualityLineInput, type QualityLine } from '../contracts/contracts';
import {
  CONTRACTUAL_ANALYSIS,
  contractualAnalysis,
  contractualLimits,
  moistureBasisProblem,
} from './contractual';

const quality: QualityLine[] = [
  { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: '42' },
  { element: 'Zn', percentage: '1', basis: 'NDW', minPct: null, maxPct: null },
  { element: 'H2O', percentage: '46', basis: 'NWW', minPct: null, maxPct: '50' },
];

describe('Contractual analysis', () => {
  it('AC1: the Contractual analysis holds min and max per element with moisture first, limited lines only', () => {
    expect(CONTRACTUAL_ANALYSIS).toBe('Contractual');
    expect(contractualAnalysis(quality).map((l) => [l.element, l.minPct, l.maxPct])).toEqual([
      ['H2O', null, '50'],
      ['Ni', '38', '42'],
    ]);
  });

  it('AC1: the limits cover every element of the table; an element with no min and no max has no limit', () => {
    expect(contractualLimits(quality).find((l) => l.element === 'Zn')).toEqual({
      element: 'Zn',
      basis: 'NDW',
      minPct: null,
      maxPct: null,
    });
  });

  it('AC1: moisture is stated on the wet basis', () => {
    expect(moistureBasisProblem({ element: 'H2O', basis: 'NDW' })).not.toBeNull();
    expect(moistureBasisProblem({ element: 'H2O', basis: 'NWW' })).toBeNull();
    const line = { element: 'H2O', percentage: '46', maxPct: '50' };
    expect(qualityLineInput.safeParse({ ...line, basis: 'NDW' }).success).toBe(false);
    expect(qualityLineInput.safeParse({ ...line, basis: 'NWW' }).success).toBe(true);
  });
});
