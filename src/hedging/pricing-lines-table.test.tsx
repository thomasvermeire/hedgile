// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { PricingLinesTable } from './LineTables';
import type { MetalPricingLine } from './lines';

afterEach(cleanup);

const line = (over: Partial<MetalPricingLine>): MetalPricingLine => ({
  id: 'pl_1',
  contractId: 'con_1',
  itemId: 'ci_1',
  side: 'buy',
  lineKind: 'physical',
  kind: 'final',
  qpEstimated: false,
  qpEvent: null,
  metal: 'Ni',
  referenceId: 'ref',
  market: 'LME',
  referenceName: 'LME Nickel Cash',
  qpType: 'avg',
  qpRule: 'month_average',
  qpMonth: '2019-01',
  qpStart: '2019-01-01',
  qpEnd: '2019-01-31',
  quantityKg: '355000.00000',
  payablePct: '70',
  currency: 'USD',
  price: '11.4',
  priceStatus: 'LAST_KNOWN',
  backtrading: false,
  systemDate: '2018-11-18T00:00:00Z',
  postingDate: '2018-11-18',
  hedgingLineCount: 22,
  ...over,
});

describe('pricing lines table', () => {
  it('AC4: Fixed / Not Yet Fixed is shown on final lines only, never on provisional pricing lines', () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <PricingLinesTable
              lines={[
                line({ id: 'final', qpEstimated: true }),
                line({
                  id: 'prov',
                  kind: 'provisional',
                  hedgingLineCount: 0,
                  priceStatus: 'KNOWN',
                }),
              ]}
            />
          ),
        },
      ],
      { initialEntries: ['/'] }
    );
    render(<RouterProvider router={router} />);
    // the provisional line comes first, the final line second
    const rows = screen.getAllByRole('row').slice(1);
    const final = within(rows[1] as HTMLElement);
    expect(final.getByText('Final')).toBeTruthy();
    expect(final.getByText('INDICATIVE')).toBeTruthy();
    expect(final.getByText(/estimated/)).toBeTruthy();
    const provisional = within(rows[0] as HTMLElement);
    expect(provisional.getByText('Provisional')).toBeTruthy();
    expect(provisional.queryByText('KNOWN')).toBeNull();
    expect(provisional.queryByText('LAST KNOWN')).toBeNull();
    expect(provisional.queryByText('NO PRICE')).toBeNull();
    expect(provisional.queryByRole('link')).toBeNull();
  });
});
