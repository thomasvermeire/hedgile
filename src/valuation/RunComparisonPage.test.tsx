// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunComparison } from './compare';
import { RunComparisonPage } from './RunComparisonPage';
import type { ValuationRun } from './runs';

afterEach(cleanup);

const run = (id: string, number: string, runDate: string): ValuationRun => ({
  id,
  number,
  runDate,
  status: 'done',
  scope: {},
  companyId: null,
  valuationMethod: 'WAVG',
  progressTotal: 1,
  progressDone: 1,
  error: null,
  startedBy: null,
  startedByName: null,
  systemDate: '2026-12-08T10:00:00.000Z',
  postingDate: '2026-12-08',
  startedAt: null,
  finishedAt: null,
});

const comparison: RunComparison = {
  from: run('vr_1', 'VR000001', '2019-01-10'),
  to: run('vr_2', 'VR000002', '2019-01-31'),
  linesAdded: 0,
  linesRemoved: 0,
  becameKnown: [
    {
      hedgingLineId: 'h1',
      pricingLineId: 'pl1',
      contractId: 'c1',
      contractNumber: 'PC000001',
      lotNumber: null,
      side: 'buy',
      metal: 'Nickel',
      quoteDay: '2019-01-15',
      quantityKg: '1000',
      oldPrice: '12',
      newPrice: '11.5',
    },
  ],
  exposure: [
    {
      metal: 'Nickel',
      fromClosingRate: '12',
      toClosingRate: '11.5',
      rows: [
        {
          key: 'openCurrentFixed',
          label: 'Open current & fixed',
          fromKg: '1000',
          toKg: '1500',
          differenceKg: '500',
          fromValueUsd: '0',
          toValueUsd: '-250',
          differenceValueUsd: '-250',
        },
      ],
    },
  ],
};

const renderPage = (c: RunComparison | null) =>
  render(
    <MemoryRouter>
      <RunComparisonPage
        runs={[comparison.to, comparison.from]}
        comparison={c}
        fromId="vr_1"
        toId="vr_2"
      />
    </MemoryRouter>
  );

describe('Compare runs page', () => {
  it('AC1 shows each line that became KNOWN with its old and new price', () => {
    renderPage(comparison);
    const row = screen.getByRole('row', { name: /PC000001/ });
    expect(row).toHaveTextContent('2019-01-15');
    expect(row).toHaveTextContent('12');
    expect(row).toHaveTextContent('11.5');
    expect(within(row).getByRole('link', { name: 'PC000001' })).toHaveAttribute(
      'href',
      '/process/hedging?pricingLine=pl1'
    );
  });

  it('AC1 says so when no line became KNOWN', () => {
    renderPage({ ...comparison, becameKnown: [] });
    expect(screen.getByText(/No hedging line went from LAST KNOWN to KNOWN/)).toBeInTheDocument();
  });

  it('AC2 shows the exposure difference per metal with its sign', () => {
    renderPage(comparison);
    const table = screen.getByRole('region', { name: 'Nickel exposure difference' });
    const row = within(table).getByRole('row', { name: /Open current/ });
    expect(row).toHaveTextContent('+500');
    expect(row).toHaveTextContent('-250');
  });

  it('asks for two runs before comparing', () => {
    renderPage(null);
    expect(screen.getByText('Choose two finished runs to compare.')).toBeInTheDocument();
  });
});
