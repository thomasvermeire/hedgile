// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { HedgingPage } from './HedgingPage';
import type { HedgingLineRow, HedgingOverview } from './views';

afterEach(cleanup);

const line = (over: Partial<HedgingLineRow>): HedgingLineRow => ({
  id: 'mhl_1',
  pricingLineId: 'pl_1',
  lotId: null,
  quoteDay: '2019-01-02',
  quantityKg: '100.00000',
  price: '11.4',
  status: 'KNOWN',
  priceDate: '2019-01-02',
  isReversal: false,
  reversesLineId: null,
  reversed: false,
  backtrading: false,
  systemDate: '2019-01-05T00:00:00Z',
  postingDate: '2019-01-05',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  side: 'buy',
  itemId: 'ci_1',
  metal: 'Nickel',
  lineKind: 'physical',
  market: 'LME',
  referenceName: 'LME Nickel Cash',
  qpType: 'avg',
  qpMonth: '2019-01',
  qpStart: '2019-01-01',
  qpEnd: '2019-01-31',
  currency: 'USD',
  ...over,
});

const overview: HedgingOverview = {
  lines: [
    line({ id: 'a', reversed: true }),
    line({ id: 'b', isReversal: true, reversesLineId: 'a', quantityKg: '-100.00000' }),
    line({ id: 'c', status: 'LAST_KNOWN', backtrading: true, price: '11.6' }),
  ],
  totals: { quantityKg: '100.00000', valueUsd: '1160.00', unpricedCount: 0 },
  exposure: [],
  options: {
    metals: ['Nickel'],
    qpMonths: ['2019-01'],
    contracts: [{ id: 'con_1', number: 'PC000001' }],
  },
};

function renderPage() {
  const router = createMemoryRouter(
    [{ path: '/process/hedging', element: <HedgingPage overview={overview} filter={{}} /> }],
    { initialEntries: ['/process/hedging'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('Process > Hedging page', () => {
  it('AC2 shows the filters, KNOWN / LAST KNOWN badges, light red backtrading rows and the grouped reversal', () => {
    const { container } = renderPage();
    for (const name of ['Metal', 'QP month', 'Contract', 'Price', 'Backtrading']) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    expect(container.querySelectorAll('.badge--known')).toHaveLength(2);
    expect(container.querySelectorAll('.badge--last-known')).toHaveLength(1);
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.classList.contains('row--backtrading'))).toEqual([false, false, true]);
    expect(rows[1]?.classList.contains('row--reversal')).toBe(true);
    expect(rows[1]?.textContent).toContain('Reversal of the line above');
    expect(container.textContent).toContain('Total 100.00000 kg, value 1160.00 USD');
  });

  it('AC2 links each contract to its own hedging lines', () => {
    renderPage();
    const link = screen.getAllByRole('link', { name: 'PC000001' })[0];
    expect(link?.getAttribute('href')).toBe('/process/hedging?contract=con_1');
  });
});
