// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Penalty } from './penalties';
import { contractPenalties, type PenaltySource } from './penalty-engine';
import { PenaltyResults } from './PenaltyResults';

afterEach(cleanup);

const base = {
  itemLineNo: null,
  currency: 'USD',
  rateBasis: 'dmt' as const,
  rejectionLimit: null,
  cap: null,
};
const schedule: Penalty[] = [
  {
    ...base,
    lineNo: 1,
    elements: 'As',
    unit: 'pct',
    freeLimit: '0.2',
    step: '0.1',
    ratePerStep: '3',
    proRata: true,
  },
  {
    ...base,
    lineNo: 2,
    elements: 'Hg',
    unit: 'ppm',
    freeLimit: '10',
    step: '4',
    ratePerStep: '1',
    proRata: false,
  },
];
const assays = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([element, percentage]) => ({
    element,
    percentage,
    basis: 'NDW' as const,
  }));
const source = (over: Partial<PenaltySource>): PenaltySource => ({
  kind: 'lot',
  id: 'lot1',
  number: 'PC000001/01/1/01',
  contractId: 'c1',
  itemLineNo: 1,
  nwwKg: '6250000',
  ndwKg: '5000000',
  provisional: null,
  final: null,
  ...over,
});

describe('PenaltyResults on the Quality tab', () => {
  it('AC4 shows provisional and final side by side, per element and in total', () => {
    const result = contractPenalties({ id: 'c1', currency: 'USD', penalties: schedule }, [
      source({
        provisional: {
          stageCode: 'PA',
          analysisId: 'a1',
          assays: assays({ As: '0.32', Hg: '0.0014' }),
        },
        final: { stageCode: 'FA', analysisId: 'a2', assays: assays({ As: '0.25', Hg: '0.0014' }) },
      }),
    ]);
    if (!result) throw new Error('no result');
    render(<PenaltyResults penalties={result} />);
    const table = screen.getByRole('region', { name: /Penalties of Lot PC000001\/01\/1\/01/ });
    expect(within(table).getByText('Provisional · PA analysis')).toBeTruthy();
    expect(within(table).getByText('Final · FA analysis')).toBeTruthy();
    const as = within(table).getByRole('rowheader', { name: 'As' }).closest('tr');
    expect(as?.textContent).toContain('0.32 %');
    expect(as?.textContent).toContain('USD 18,000.00');
    expect(as?.textContent).toContain('USD 7,500.00');
    const total = within(table).getByRole('rowheader', { name: 'Total' }).closest('tr');
    expect(total?.textContent).toContain('USD 4.60 /dmt');
    expect(total?.textContent).toContain('USD 23,000.00');
    expect(total?.textContent).toContain('USD 2.50 /dmt');
    expect(total?.textContent).toContain('USD 12,500.00');
    expect(screen.getByTestId('penalty-total-applied').textContent).toBe('USD 12,500.00');
  });

  it('AC5 a missing assay reads "Not calculable", never 0, and a missing stage "No analysis yet"', () => {
    const result = contractPenalties({ id: 'c1', currency: 'USD', penalties: schedule }, [
      source({
        provisional: { stageCode: 'PA', analysisId: 'a1', assays: assays({ As: '0.32' }) },
      }),
    ]);
    if (!result) throw new Error('no result');
    render(<PenaltyResults penalties={result} />);
    const hg = screen.getByRole('rowheader', { name: 'Hg' }).closest('tr');
    expect(hg?.textContent).toContain('Not calculable (no Hg assay)');
    expect(hg?.textContent).not.toContain('0.00');
    expect(screen.getByText('Final · No analysis yet')).toBeTruthy();
    expect(screen.getByTestId('penalty-total-provisional').textContent).toBe('Not calculable');
    expect(screen.getByTestId('penalty-total-final').textContent).toBe('Not calculable');
  });
});
