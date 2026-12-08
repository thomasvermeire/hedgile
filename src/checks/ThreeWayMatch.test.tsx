// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ThreeWayMatch } from './ThreeWayMatch';
import type { MatchRow, ThreeWayMatch as Match } from './three-way';

afterEach(cleanup);

const row = (over: Partial<MatchRow>): MatchRow => ({
  key: 'k',
  group: 'quantity',
  label: 'Field',
  unit: 'mt',
  contract: null,
  delivery: null,
  analysis: null,
  invoice: '1',
  expected: '1',
  expectedSource: 'Lots of the delivery',
  deviationPct: '0.00000',
  status: 'ok',
  ...over,
});

const match: Match = {
  invoiceId: 'inv_1',
  invoiceNumber: 'PI000001',
  kind: 'provisional',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  deliveryId: 'del_1',
  deliveryNumber: 'PC000001/01/1',
  tolerancePct: 5,
  qualityStage: 'PA',
  flagged: 1,
  notComparable: 1,
  rows: [
    row({ key: 'nww', label: 'Wet weight (NWW)', contract: '1643.51852', delivery: '1826.872' }),
    row({
      key: 'ndw',
      label: 'Dry weight (DMT)',
      invoice: '1000',
      expected: '949.97344',
      deviationPct: '5.2661',
      status: 'flagged',
    }),
    row({
      key: 'price:Ni',
      group: 'prices',
      label: 'Ni price',
      unit: 'USD/t',
      expected: null,
      deviationPct: null,
      status: 'not_comparable',
    }),
    row({ key: 'currency', group: 'terms', label: 'Currency', unit: '', deviationPct: null }),
  ],
};

describe('ThreeWayMatch', () => {
  it('AC1 groups the fields and shows the three documents side by side', () => {
    render(<ThreeWayMatch match={match} />);
    for (const heading of ['Contract', 'Delivery', 'Analysis', 'Invoice', 'Hedgile']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeTruthy();
    }
    for (const group of ['Quantity', 'Prices', 'Terms']) {
      expect(screen.getByRole('columnheader', { name: group })).toBeTruthy();
    }
    const nww = screen.getByText('Wet weight (NWW)').closest('tr');
    expect(nww?.textContent).toContain('1643.51852');
    expect(nww?.textContent).toContain('1826.872');
  });

  it('AC3 shows each deviation in % and highlights only the rows above the tolerance', () => {
    const { container } = render(<ThreeWayMatch match={match} />);
    const flagged = container.querySelectorAll('.check-flagged');
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.textContent).toContain('Dry weight');
    expect(flagged[0]?.textContent).toContain('+5.3%');
    expect(screen.getByText('Wet weight (NWW)').closest('tr')?.textContent).toContain('0%');
    expect(screen.getByText(/1 above ±5%/)).toBeTruthy();
  });

  it('says what has nothing to be compared with yet', () => {
    render(<ThreeWayMatch match={match} />);
    expect(screen.getByText(/1 figure has nothing to be compared with yet/)).toBeTruthy();
    expect(screen.getByText('Ni price').closest('tr')?.textContent).toContain('n/a');
  });
});
