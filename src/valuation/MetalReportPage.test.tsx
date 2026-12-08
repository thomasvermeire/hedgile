// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunLine } from './lines';
import { MetalReportPage } from './MetalReportPage';
import { buildMetalReport, REPORT_ROWS } from './report';
import type { ValuationRun } from './runs';

const run = (id: string, number: string, runDate: string): ValuationRun => ({
  id,
  number,
  runDate,
  status: 'done',
  scope: {},
  companyId: 'co',
  valuationMethod: 'WAVG',
  progressTotal: 1,
  progressDone: 1,
  error: null,
  startedBy: 'u1',
  startedByName: 'Ingrid',
  systemDate: '2026-12-08T10:00:00.000Z',
  postingDate: '2026-12-08',
  startedAt: null,
  finishedAt: null,
});

const buy: RunLine = {
  id: 'l1',
  hedgingLineId: 'h1',
  pricingLineId: 'pl',
  contractId: 'c',
  contractNumber: 'PC000001',
  itemId: 'it',
  lotId: null,
  lotNumber: null,
  lineKind: 'physical',
  side: 'buy',
  metal: 'Nickel',
  referenceId: 'ref',
  quoteDay: '2019-01-02',
  deliveryDate: '2018-12-13',
  quantityKg: '362257.49',
  delivered: true,
  fixed: true,
  price: '11.45',
  closingPrice: '12.17',
  isReversal: false,
  storedStatus: 'KNOWN',
};

afterEach(cleanup);

describe('Metal Report page', () => {
  const report = buildMetalReport({
    metal: 'Nickel',
    closingRate: '12.17',
    closingDate: '2019-05-03',
    method: 'WAVG',
    lines: [buy],
  });
  const first = run('vr_1', 'VR000001', '2019-05-05');

  it('AC1 shows one table per metal with volume (kg metal), total value (USD) and unit price (USD/kg metal)', () => {
    render(<MetalReportPage runs={[first]} selected={{ run: first, reports: [report] }} />);
    const table = screen.getByRole('table', { name: 'Nickel Metal Report' });
    for (const heading of ['Volume (kg metal)', 'Total value (USD)', 'Unit price (USD/kg metal)']) {
      expect(within(table).getByRole('columnheader', { name: heading })).toBeTruthy();
    }
    for (const row of REPORT_ROWS) {
      expect(within(table).getAllByRole('rowheader', { name: row.label }).length).toBeGreaterThan(
        0
      );
    }
    expect(within(table).getAllByText('362,257.49000').length).toBeGreaterThan(0);
    expect(screen.getByText(/Closing rate 12\.170000 USD\/kg on 2019-05-03/)).toBeTruthy();
  });

  it('AC1 offers the finished runs to choose from, and says so when there is none', () => {
    const { unmount } = render(
      <MetalReportPage runs={[first]} selected={{ run: first, reports: [report] }} />
    );
    expect(screen.getByRole('option', { name: /VR000001 · run date 2019-05-05/ })).toBeTruthy();
    unmount();
    render(<MetalReportPage runs={[]} selected={null} />);
    expect(screen.getByText(/No finished valuation run yet/)).toBeTruthy();
  });
});
