// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { add, amount, equals } from '../units/decimal';
import {
  DEFAULT_PRICE_DECIMALS,
  displayPrice,
  HedgingLinesTable,
  PricingLinesTable,
} from './LineTables';
import { hedgingTotals, type MetalPricingLine } from './lines';
import type { HedgingLineRow } from './views';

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
  qpEvent: null,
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
    const table = screen.getByRole('table', { name: /^Pricing lines/ });
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(heads.join('|')).not.toMatch(/Payable/);
    expect(table.textContent).not.toContain('46%');
  });

  it('S-AC4: quantity is shown in kg and the price column is USD/kg', () => {
    show();
    const table = screen.getByRole('table', { name: /^Pricing lines/ });
    expect(table.textContent).toContain('35,500.000');
    expect(within(table).getByRole('columnheader', { name: 'Contained metal (kg)' })).toBeTruthy();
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

const nickel: MetalPricingLine = {
  ...line,
  id: 'pl_ni',
  metal: 'Nickel',
  referenceId: 'ref_ni',
  market: 'LME',
  referenceName: 'LME Nickel Cash',
  quantityKg: '355000.00000',
  hedgingLineCount: 22,
};

describe('Pricing lines table: quantity decimals', () => {
  it('AC2 Contained metal shows the quantity decimals (default 3: 355,000.000 kg Ni, 35,500.000 kg Co)', () => {
    render(
      <MemoryRouter>
        <PricingLinesTable lines={[nickel, line]} />
      </MemoryRouter>
    );
    const text = screen
      .getAllByRole('table', { name: /^Pricing lines/ })
      .map((t) => t.textContent)
      .join('|');
    expect(text).toContain('355,000.000');
    expect(text).toContain('35,500.000');
    cleanup();
    render(
      <MemoryRouter>
        <PricingLinesTable lines={[nickel, line]} quantityDecimals={1} />
      </MemoryRouter>
    );
    expect(screen.getByRole('table', { name: 'Pricing lines Nickel' }).textContent).toContain(
      '355,000.0'
    );
  });
});

function hedgingRow(i: number, quantityKg: string, pricingLineId = 'pl_ni'): HedgingLineRow {
  return {
    id: `hl_${pricingLineId}_${i}`,
    pricingLineId,
    lotId: null,
    quoteDay: '2019-01-02',
    quantityKg,
    price: '11.5',
    status: 'KNOWN',
    priceDate: '2019-01-02',
    isReversal: false,
    reversesLineId: null,
    reversed: false,
    backtrading: false,
    systemDate: '2018-12-01T00:00:00Z',
    postingDate: '2018-12-01',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    side: 'buy',
    itemId: 'item_1',
    metal: pricingLineId === 'pl_ni' ? 'Nickel' : 'Cobalt',
    lineKind: 'physical',
    market: 'LME',
    referenceName: 'LME Nickel Cash',
    qpType: 'avg',
    qpMonth: '2019-01',
    qpStart: '2019-01-02',
    qpEnd: '2019-01-31',
    currency: 'USD',
  };
}

/** 22 Ni lines of 355,000 kg as the split stores them (cumulative rounding): 16136.36364 or 16136.36363 kg. */
const niRows = Array.from({ length: 22 }, (_, i) => {
  const cumulative = (n: number) => (35500000000n * BigInt(n) * 2n + 22n) / 44n;
  const kg = cumulative(i + 1) - cumulative(i);
  return hedgingRow(i, `${kg / 100000n}.${String(kg % 100000n).padStart(5, '0')}`);
});
const coRows = Array.from({ length: 7 }, (_, i) =>
  hedgingRow(i, i < 6 ? '5071.42857' : '5071.42858', 'pl_co')
);

describe('Hedging lines table: quantity decimals', () => {
  const quantities = () =>
    within(screen.getByRole('table', { name: 'Hedging lines' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => (r.querySelectorAll('td')[11]?.textContent ?? '').replace(/,/g, ''));

  it('AC2 quantities and the total show the quantity decimals', () => {
    const rows = [...niRows, ...coRows];
    render(
      <MemoryRouter>
        <HedgingLinesTable lines={rows} totals={hedgingTotals(rows)} quantityDecimals={3} />
      </MemoryRouter>
    );
    expect(quantities()[0]).toBe('16136.364');
    expect(document.querySelector('.hedging-totals')?.textContent).toContain(
      'Total 390,500.000 kg'
    );
  });

  it('AC4 the shown lines add up exactly to the shown total; the last Ni line takes the remainder', () => {
    const rows = [...niRows, ...coRows];
    render(
      <MemoryRouter>
        <HedgingLinesTable lines={rows} totals={hedgingTotals(rows)} quantityDecimals={3} />
      </MemoryRouter>
    );
    const shown = quantities();
    expect(shown.slice(0, 21)).toEqual(Array<string>(21).fill('16136.364'));
    expect(shown[21]).toBe('16136.356');
    expect(shown[28]).toBe('5071.426');
    const sum = shown.reduce((acc, q) => add(acc, amount(q)), amount('0'));
    expect(equals(sum, amount('390500.000'))).toBe(true);
  });

  it('AC3 without quantity decimals (Process > Hedging) the stored quantities are shown as they are', () => {
    render(
      <MemoryRouter>
        <HedgingLinesTable lines={niRows} totals={hedgingTotals(niRows)} />
      </MemoryRouter>
    );
    expect(quantities()[0]).toBe('16136.36364');
    expect(quantities()[1]).toBe('16136.36363');
    expect(document.querySelector('.hedging-totals')?.textContent).toContain(
      'Total 355000.00000 kg'
    );
  });
});
