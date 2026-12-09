// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceAverages } from './PriceAverages';
import { PriceChart } from './PriceChart';
import { PriceMonthTiles } from './PriceMonthTiles';
import { PriceTable } from './PriceTable';
import { priceToKg } from './price-units';
import type { PriceRow } from './types';

afterEach(cleanup);

const css = readFileSync('src/styles/app.css', 'utf8');

/** Every declaration body of the rules whose selector list holds exactly `selector`. */
function rules(selector: string): string[] {
  const bodies: string[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.matchAll(pattern)) {
    const selectors = (m[1] ?? '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((s) => s.trim());
    if (selectors.includes(selector)) bodies.push(m[2] ?? '');
  }
  return bodies;
}

/** The last value `property` gets across the rules for `selector` (later rules win). */
function value(selector: string, property: string): string | undefined {
  let found: string | undefined;
  for (const body of rules(selector)) {
    for (const m of body.matchAll(new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+)`, 'g'))) {
      found = m[1]?.trim();
    }
  }
  return found;
}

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

function inPage(ui: React.ReactElement) {
  return render(<div className="mp-page">{ui}</div>);
}

describe('Metal price page layout', () => {
  it('cards on the metal page stack their parts instead of the shared flex row', () => {
    // the shared card is a flex row, which squeezed each card's parts side by side
    expect(value('.card', 'display')).toBe('flex');
    expect(value('.mp-page .card', 'display')).toBe('block');
  });

  it('AC1 the Prices title and hint sit above the table, which uses the full card width', () => {
    const { container } = inPage(
      <PriceTable prices={[row('2018-12-03', '11000.00')]} unitLabel="USD/t" />
    );
    const card = container.querySelector('.mp-prices.card');
    expect(card).not.toBeNull();
    const parts = [...(card?.children ?? [])].map((el) => el.className);
    expect(parts).toEqual(['mp-prices__head', 'mp-prices__scroll']);
    expect(card?.querySelector('.mp-prices__head h2')).toHaveTextContent('Prices');
    expect(value('.mp-page .card', 'display')).toBe('block');
    expect(value('.mp-table', 'width')).toBe('100%');
  });

  it('AC2 the chart spans the card width with the period buttons and date range on one line above it', () => {
    const { container } = inPage(
      <PriceChart
        points={[
          { date: '2018-11-01', value: '11000' },
          { date: '2018-12-03', value: '11200' },
        ]}
        unitLabel="USD/t"
      />
    );
    const card = container.querySelector('.mp-chart.card');
    const parts = [...(card?.children ?? [])].map((el) => el.getAttribute('class'));
    expect(parts[0]).toBe('mp-chart__bar');
    expect(parts[1]).toBe('mp-chart__svg');
    const bar = card?.querySelector('.mp-chart__bar');
    expect(bar?.querySelector('[role="tablist"]')).not.toBeNull();
    expect(bar?.querySelector('[data-testid="chart-view"]')).not.toBeNull();
    expect(value('.mp-chart__bar', 'display')).toBe('flex');
    expect(value('.mp-chart__bar', 'justify-content')).toBe('space-between');
    expect(value('.mp-chart__svg', 'width')).toBe('100%');
    expect(value('.mp-page .card', 'display')).toBe('block');
  });

  it("AC3 the month tiles show the label above the figure, and above 'No prices yet'", () => {
    const { container } = inPage(
      <PriceMonthTiles
        averages={[{ month: '2018-12', average: '11000', count: 3 }]}
        unitLabel="USD/t"
      />
    );
    const tiles = [...container.querySelectorAll('.mp-tile.card')];
    expect(tiles.length).toBe(2);
    for (const tile of tiles) {
      const first = tile.children[0];
      expect(first?.className).toBe('mp-label');
      expect(['mp-tile__figure', 'mp-tile__empty']).toContain(tile.children[1]?.className);
    }
    expect(screen.getAllByText('No prices yet').length).toBeGreaterThan(0);
    expect(value('.mp-page .card', 'display')).toBe('block');
  });

  it('AC4 the column header and the Add price row stay at the top while the prices scroll', () => {
    const { container } = inPage(
      <PriceTable
        prices={[row('2018-12-03', '11000.00'), row('2018-12-04', '11100.00')]}
        unitLabel="USD/t"
        entryRow={
          <tr className="mp-entry">
            <td colSpan={5}>Add price</td>
          </tr>
        }
      />
    );
    const thead = container.querySelector('.mp-table thead');
    expect(thead?.querySelector('tr.mp-entry')).not.toBeNull();
    expect(container.querySelector('.mp-table tbody tr.mp-entry')).toBeNull();
    expect(container.querySelectorAll('.mp-table tbody tr')).toHaveLength(2);
    expect(value('.mp-prices .mp-table thead', 'position')).toBe('sticky');
    expect(value('.mp-prices .mp-table thead', 'top')).toBe('0');
    expect(value('.mp-prices__scroll', 'overflow-y')).toBe('auto');
  });

  it('AC5 Monthly average and Import and export keep their stacked layout', () => {
    const { container } = inPage(
      <PriceAverages
        averages={[{ month: '2018-12', average: '11000', count: 3 }]}
        unitLabel="USD/t"
      />
    );
    const card = container.querySelector('.mp-card.card');
    expect(card?.children[0]?.tagName).toBe('H2');
    expect(value('.mp-page .card', 'display')).toBe('block');
    // the two cards stay side by side in their own grid, each stacked inside
    expect(value('.mp-bottom', 'display')).toBe('grid');
  });
});
