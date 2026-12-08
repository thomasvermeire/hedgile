// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrillDown } from './drill';
import type { RunLine } from './lines';
import { MetalReportPage } from './MetalReportPage';
import { buildMetalReport } from './report';
import type { ValuationRun } from './runs';

const get = vi.fn();
vi.mock('../web/api', () => ({ api: { get: (...args: unknown[]) => get(...args) } }));

const run: ValuationRun = {
  id: 'vr_1',
  number: 'VR000001',
  runDate: '2019-05-05',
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
};

const buy: RunLine = {
  id: 'l1',
  hedgingLineId: 'h1',
  pricingLineId: 'pl1',
  contractId: 'con1',
  contractNumber: 'PC000001',
  itemId: 'it',
  lotId: 'lot1',
  lotNumber: 'LOT-1',
  lineKind: 'physical',
  side: 'buy',
  metal: 'Nickel',
  referenceId: 'ref',
  quoteDay: '2019-01-02',
  deliveryDate: '2018-12-13',
  quantityKg: '1000',
  delivered: true,
  fixed: true,
  price: '10',
  closingPrice: '12',
  isReversal: false,
  storedStatus: 'KNOWN',
};

const report = buildMetalReport({
  metal: 'Nickel',
  closingRate: '12',
  closingDate: '2019-05-03',
  method: 'WAVG',
  lines: [buy],
});
const row = (key: string) => {
  const found = report.rows.find((r) => r.key === key);
  if (!found) throw new Error(key);
  return found;
};

const drill = (key: string, over: Partial<DrillDown> = {}): DrillDown => ({
  run: { id: 'vr_1', number: 'VR000001', runDate: '2019-05-05' },
  metal: 'Nickel',
  row: row(key),
  basis: 'lines',
  derivedFrom: [],
  groups: [
    {
      contractId: 'con1',
      contractNumber: 'PC000001',
      side: 'buy',
      contractUrl: '/process/purchasing/contracts/con1',
      hedgingUrl: '/process/hedging?metal=Nickel&contract=con1',
      kg: '1000.00000',
      valueUsd: '10000.00',
      entries: [
        {
          line: buy,
          sign: 1,
          kg: '1000.00000',
          valueUsd: '10000.00000000',
          contractUrl: '/process/purchasing/contracts/con1',
          lotUrl: '/process/purchasing/lots?lot=lot1',
          pricingLineUrl: '/process/hedging?pricingLine=pl1',
        },
      ],
    },
  ],
  sum: { kg: '1000.00000', valueUsd: '10000.00' },
  addsUp: true,
  ...over,
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <MetalReportPage runs={[run]} selected={{ run, reports: [report] }} />
    </MemoryRouter>
  );

afterEach(() => {
  cleanup();
  get.mockReset();
});

describe('Metal Report drill-down', () => {
  it('AC1 opening a figure lists its contracts, lots and lines, linked to them', async () => {
    get.mockResolvedValue(drill('purchases.deliveredFixed'));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show the lines behind Nickel Purchases: Delivered & Fixed',
      })
    );
    const panel = await screen.findByRole('region', {
      name: 'Lines behind Nickel Purchases: Delivered & Fixed',
    });
    expect(get).toHaveBeenCalledWith(
      '/valuation-runs/vr_1/drill?metal=Nickel&row=purchases.deliveredFixed'
    );
    expect(within(panel).getByRole('link', { name: 'PC000001' }).getAttribute('href')).toBe(
      '/process/purchasing/contracts/con1'
    );
    expect(within(panel).getByRole('link', { name: 'LOT-1' }).getAttribute('href')).toBe(
      '/process/purchasing/lots?lot=lot1'
    );
    expect(within(panel).getByRole('link', { name: 'Physical line' }).getAttribute('href')).toBe(
      '/process/purchasing/contracts/con1?pricingLine=pl1'
    );
  });

  it('AC2 the panel says the lines add up to the figure, and says so when they do not', async () => {
    get.mockResolvedValue(drill('purchases.deliveredFixed'));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show the lines behind Nickel Purchases: Delivered & Fixed',
      })
    );
    await screen.findByText(/The lines add up to the figure: 1,000.00000 kg and 10,000.00 USD/);
    cleanup();
    get.mockResolvedValue(
      drill('purchases.deliveredFixed', {
        addsUp: false,
        sum: { kg: '999.00000', valueUsd: '9990.00' },
      })
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show the lines behind Nickel Purchases: Delivered & Fixed',
      })
    );
    await screen.findByText(/The lines add up to 999.00000 kg and 9,990.00 USD, the report shows/);
  });

  it('AC1 a derived figure shows the rows it is worked out from instead of a sum', async () => {
    get.mockResolvedValue(
      drill('commitmentsBalance', {
        basis: 'derived',
        addsUp: false,
        derivedFrom: [row('purchaseCommitments.total'), row('salesCommitments.total')],
      })
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show the lines behind Nickel Open positions: COMMITMENTS BALANCE',
      })
    );
    await screen.findByText(/worked out from other figures of the report/);
    expect(screen.queryByText(/The lines add up/)).toBeNull();
  });

  it('AC1 a figure that cannot be loaded says so', async () => {
    get.mockRejectedValue(new Error('boom'));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show the lines behind Nickel Purchases: Delivered & Fixed',
      })
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });
});
