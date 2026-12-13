import { describe, expect, it } from 'vitest';
import { qualityLineInput, type QualityLine } from '../contracts/contracts';
import {
  CONTRACTUAL_ANALYSIS,
  contractualAnalysis,
  contractualLimits,
  contractualStageValues,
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

describe('Contractual analysis as a stage value (CA)', () => {
  const table: QualityLine[] = [
    { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: '42' },
    {
      element: 'Co',
      percentage: '4',
      basis: 'NDW',
      minPct: '2',
      maxPct: '5',
      contractualPct: '3.5',
    },
    { element: 'As', percentage: '0', basis: 'NDW', minPct: null, maxPct: '0.5' },
    { element: 'H2O', percentage: '46', basis: 'NWW', minPct: '40', maxPct: '50' },
    { element: 'Zn', percentage: '1', basis: 'NDW', minPct: '0.1', maxPct: null },
    { element: 'Pb', percentage: '1', basis: 'NDW', minPct: null, maxPct: null },
  ];
  const payable = new Set(['Ni', 'Co']);

  it('AC2: a value can sit next to min and max, and a line with only a value is part of the analysis', () => {
    const lines = contractualAnalysis([
      ...table,
      {
        element: 'Cu',
        percentage: '1',
        basis: 'NDW',
        minPct: null,
        maxPct: null,
        contractualPct: '1.2',
      },
    ]);
    expect(lines.find((l) => l.element === 'Co')).toMatchObject({
      minPct: '2',
      maxPct: '5',
      valuePct: '3.5',
    });
    expect(lines.find((l) => l.element === 'Cu')).toMatchObject({ valuePct: '1.2' });
    expect(lines.find((l) => l.element === 'Pb')).toBeUndefined();
  });

  it('AC2: the line input accepts a value and refuses a value outside 0-100', () => {
    const base = { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38' };
    expect(qualityLineInput.parse({ ...base, contractualPct: '41' }).contractualPct).toBe('41');
    expect(qualityLineInput.parse(base).contractualPct).toBeNull();
    expect(qualityLineInput.safeParse({ ...base, contractualPct: '101' }).success).toBe(false);
  });

  it('AC3: with no value, a payable metal takes its minimum and an impurity its maximum', () => {
    const values = contractualStageValues(table, payable);
    const of = (e: string) => values.find((v) => v.element === e);
    expect(of('Ni')).toMatchObject({ kind: 'payable', valuePct: '38', source: 'min' });
    expect(of('As')).toMatchObject({ kind: 'impurity', valuePct: '0.5', source: 'max' });
  });

  it('AC3: moisture takes its maximum, the stated value wins, and a missing bound falls back to the other', () => {
    const values = contractualStageValues(table, payable);
    const of = (e: string) => values.find((v) => v.element === e);
    expect(of('H2O')).toMatchObject({ kind: 'moisture', valuePct: '50', source: 'max' });
    expect(of('Co')).toMatchObject({ valuePct: '3.5', source: 'stated' });
    // an impurity with only a minimum falls back to it
    expect(of('Zn')).toMatchObject({ kind: 'impurity', valuePct: '0.1', source: 'min' });
    // no limit and no value: not part of the analysis
    expect(of('Pb')).toBeUndefined();
  });

  it('AC3: a payable metal with only a maximum falls back to it, and an element with nothing has no value', () => {
    const values = contractualStageValues(
      [{ element: 'Ni', percentage: '40', basis: 'NDW', minPct: null, maxPct: '42' }],
      payable
    );
    expect(values[0]).toMatchObject({ valuePct: '42', source: 'max' });
    expect(contractualStageValues([], payable)).toEqual([]);
  });
});
