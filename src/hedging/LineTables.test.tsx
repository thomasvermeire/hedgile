// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_PRICE_DECIMALS, displayPrice, PricingLinesTable } from './LineTables';
import type { MetalPricingLine } from './lines';

afterEach(cleanup);

const line: MetalPricingLine = {
  id: 'pl_1',
  contractId: 'con_1',
  itemId: 'item_1',
  side: 'buy',
  lineKind: 'physical',
  metal: 'Cobalt',
  referenceId: 'ref_co',
  market: 'MB',
  referenceName: 'MB Cobalt Low Grade',
  qpType: 'avg',
  qpRule: 'fixed_month',
  kind: 'final',
  qpEstimated: false,
  qpMonth: '2019-04',
  qpStart: '2019-04-01',
  qpEnd: '2019-04-30',
  quantityKg: '35500.00000',
  payablePct: '46',
  currency: 'USD',
  price: '32.000000000012',
  priceStatus: 'KNOWN',
  backtrading: false,
  systemDate: '2018-12-01T00:00:00Z',
  postingDate: '2018-12-01',
  hedgingLineCount: 7,
};

const show = (decimals?: number) =>
  render(
    <MemoryRouter>
      <PricingLinesTable
        lines={[line]}
        {...(decimals === undefined ? {} : { priceDecimals: decimals })}
      />
    </MemoryRouter>
  );

describe('Pricing lines table', () => {
  it('S-AC6: has no Payable % column', () => {
    show();
    const table = screen.getByRole('table', { name: 'Pricing lines' });
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(heads.join('|')).not.toMatch(/Payable/);
    expect(table.textContent).not.toContain('46%');
  });

  it('S-AC4: quantity is shown in kg and the price column is USD/kg', () => {
    show();
    const table = screen.getByRole('table', { name: 'Pricing lines' });
    expect(table.textContent).toContain('35500.00000 kg');
    expect(within(table).getByRole('columnheader', { name: 'Price (USD/kg)' })).toBeTruthy();
  });

  it('S-AC5: prices show 5 decimals by default, and the display setting changes only the display', () => {
    expect(DEFAULT_PRICE_DECIMALS).toBe(5);
    show();
    expect(screen.getByRole('table').textContent).toContain('32.00000');
    expect(screen.getByRole('table').textContent).not.toContain('32.000000000012');
    cleanup();
    show(2);
    expect(screen.getByRole('table').textContent).toContain('32.00');
    expect(displayPrice('32.000000000012', 8)).toBe('32.00000000');
    expect(displayPrice('1.234565', 5)).toBe('1.23457');
  });
});
