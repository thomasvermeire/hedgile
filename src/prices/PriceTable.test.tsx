// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceTable } from './PriceTable';
import { priceToKg, trend } from './price-units';
import type { PriceRow } from './types';

afterEach(cleanup);

function row(date: string, usdPerTonne: string): PriceRow {
  return {
    id: `p_${date}`,
    date,
    value: usdPerTonne,
    valueKg: priceToKg(usdPerTonne, 'mt'),
    sourceType: 'upload',
    postingDate: '2026-12-08',
    systemDate: '2026-12-08T10:00:00.000Z',
    review: null,
    enteredBy: null,
    adjustment: null,
  };
}

describe('AC2 price table', () => {
  const prices = [
    row('2018-12-03', '11000.00'),
    row('2018-12-04', '11100.00'),
    row('2018-12-05', '11100.00'),
    row('2018-12-06', '10900.50'),
  ];

  it('AC2: runs newest first', () => {
    render(<PriceTable prices={prices} unitLabel="USD/t" />);
    const dates = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell')[0]?.textContent);
    expect(dates).toEqual(['06 Dec 2018', '05 Dec 2018', '04 Dec 2018', '03 Dec 2018']);
  });

  it('AC2: lower than the previous price is red, higher is green, equal is black', () => {
    render(<PriceTable prices={[...prices].reverse()} unitLabel="USD/t" />);
    const trendOf = (date: string) =>
      screen
        .getByText(date)
        .closest('tr')
        ?.querySelector('[data-trend]')
        ?.getAttribute('data-trend');
    expect(trendOf('06 Dec 2018')).toBe('down'); // 10,900.50 after 11,100.00
    expect(trendOf('05 Dec 2018')).toBe('same'); // equal to 12-04
    expect(trendOf('04 Dec 2018')).toBe('up'); // 11,100.00 after 11,000.00
    expect(trendOf('03 Dec 2018')).toBe('same'); // nothing before it
    const cell = (d: string) => screen.getByText(d).closest('tr')?.querySelector('[data-trend]');
    expect(cell('06 Dec 2018')).toHaveClass('mp-change--down');
    expect(cell('06 Dec 2018')).toHaveTextContent('▼ 199.50');
    expect(cell('04 Dec 2018')).toHaveClass('mp-change--up');
    expect(cell('04 Dec 2018')).toHaveTextContent('▲ 100.00');
    expect(cell('05 Dec 2018')).toHaveClass('mp-change--same');
  });

  it('AC2: the colour is not carried by colour alone', () => {
    render(<PriceTable prices={prices} unitLabel="USD/t" />);
    expect(screen.getAllByText(/lower than the previous price/)).toHaveLength(1);
    expect(screen.getAllByText(/higher than the previous price/)).toHaveLength(1);
  });

  it('AC2: compares exact values, so a tiny difference still counts', () => {
    expect(trend('11.000000000001', '11')).toBe('up');
    expect(trend('11', '11.000000000001')).toBe('down');
    expect(trend('11.0', '11')).toBe('same');
    expect(trend('11', null)).toBe('same');
  });
});
