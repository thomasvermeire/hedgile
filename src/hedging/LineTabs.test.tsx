// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { add, amount, equals } from '../units/decimal';
import { HEDGING_COLUMNS, kgPerQuoteDay, PRICING_COLUMNS, priceSource, qpChip } from './line-tabs';
import { ContractHedgingLines, PricingLinesTable } from './LineTables';
import type { MetalPricingLine } from './lines';
import type { HedgingLineRow } from './views';

afterEach(cleanup);

/** PC000001 as the engine builds it: Ni M+1 of the (estimated) title transfer, Co fixed April 2019. */
const pricing = (over: Partial<MetalPricingLine>): MetalPricingLine => ({
  id: 'pl_ni',
  contractId: 'con_1',
  itemId: 'ci_1',
  side: 'buy',
  lineKind: 'physical',
  kind: 'final',
  qpEstimated: true,
  metal: 'Nickel',
  referenceId: 'ref_ni',
  market: 'LME',
  referenceName: 'LME Nickel Cash',
  qpType: 'avg',
  qpRule: 'month_average',
  qpMonth: '2019-01',
  qpStart: '2019-01-02',
  qpEnd: '2019-01-31',
  quantityKg: '355000.00000',
  payablePct: '70',
  currency: 'USD',
  price: '11.513000000000',
  priceStatus: 'LAST_KNOWN',
  backtrading: true,
  systemDate: '2018-11-18T00:00:00Z',
  postingDate: '2018-11-18',
  hedgingLineCount: 22,
  ...over,
});

const niFinal = pricing({});
const niProvisional = pricing({
  id: 'pl_ni_p',
  kind: 'provisional',
  qpRule: 'first_n_business_days',
  qpMonth: '2018-12',
  qpStart: '2018-12-03',
  qpEnd: '2018-12-14',
  price: '11.05',
  priceStatus: 'KNOWN',
  hedgingLineCount: 0,
});
const coFinal = pricing({
  id: 'pl_co',
  qpEstimated: false,
  metal: 'Cobalt',
  referenceId: 'ref_co',
  market: 'MB',
  referenceName: 'MB Cobalt Low Grade',
  qpRule: 'fixed_month',
  qpMonth: '2019-04',
  qpStart: '2019-04-01',
  qpEnd: '2019-04-30',
  quantityKg: '35500.00000',
  payablePct: '46',
  price: '32.000000000012',
  priceStatus: 'LAST_KNOWN',
  hedgingLineCount: 7,
});
const coProvisional = pricing({
  ...coFinal,
  id: 'pl_co_p',
  kind: 'provisional',
  qpEstimated: true,
  qpRule: 'first_n_business_days',
  qpMonth: '2018-12',
  qpStart: '2018-12-03',
  qpEnd: '2018-12-14',
  price: '30.5',
  priceStatus: 'KNOWN',
  hedgingLineCount: 0,
});
/** Final lines first on purpose: the table puts each metal's provisional line first. */
const pricingLines = [niFinal, coFinal, niProvisional, coProvisional];

function hedgingRow(
  pricingLineId: string,
  i: number,
  quantityKg: string,
  status: HedgingLineRow['status'],
  over: Partial<HedgingLineRow> = {}
): HedgingLineRow {
  const ni = pricingLineId === 'pl_ni';
  return {
    id: `hl_${pricingLineId}_${i}`,
    pricingLineId,
    lotId: null,
    quoteDay: `${ni ? '2019-01' : '2019-04'}-${String(i + 2).padStart(2, '0')}`,
    quantityKg,
    price: ni ? '11.5' : '32',
    status,
    priceDate: ni ? '2019-01-02' : '2019-04-03',
    isReversal: false,
    reversesLineId: null,
    reversed: false,
    backtrading: false,
    systemDate: '2018-11-18T00:00:00Z',
    postingDate: '2018-11-18',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    side: 'buy',
    itemId: 'ci_1',
    metal: ni ? 'Nickel' : 'Cobalt',
    lineKind: 'physical',
    market: ni ? 'LME' : 'MB',
    referenceName: ni ? 'LME Nickel Cash' : 'MB Cobalt Low Grade',
    qpType: 'avg',
    qpMonth: ni ? '2019-01' : '2019-04',
    qpStart: ni ? '2019-01-02' : '2019-04-01',
    qpEnd: ni ? '2019-01-31' : '2019-04-30',
    currency: 'USD',
    ...over,
  };
}

/** 22 Ni lines as the split stores them (cumulative rounding): 16136.36364 or 16136.36363 kg, not fixed. */
const niRows = Array.from({ length: 22 }, (_, i) => {
  const cumulative = (n: number) => (35500000000n * BigInt(n) * 2n + 22n) / 44n;
  const kg = cumulative(i + 1) - cumulative(i);
  return hedgingRow(
    'pl_ni',
    i,
    `${kg / 100000n}.${String(kg % 100000n).padStart(5, '0')}`,
    'LAST_KNOWN'
  );
});
/** 7 Co lines: the first four fixed, the last three not yet. */
const coRows = Array.from({ length: 7 }, (_, i) =>
  hedgingRow('pl_co', i, i < 6 ? '5071.42857' : '5071.42858', i < 4 ? 'KNOWN' : 'LAST_KNOWN')
);
const hedgingRows = [...niRows, ...coRows];

function showPricing(props: Partial<Parameters<typeof PricingLinesTable>[0]> = {}) {
  return render(
    <MemoryRouter>
      <PricingLinesTable lines={pricingLines} {...props} />
    </MemoryRouter>
  );
}

function showHedging(props: Partial<Parameters<typeof ContractHedgingLines>[0]> = {}) {
  return render(
    <MemoryRouter>
      <ContractHedgingLines lines={hedgingRows} pricingLines={pricingLines} {...props} />
    </MemoryRouter>
  );
}

const section = (name: string) => screen.getByRole('region', { name });
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);
const plain = (text: string | null | undefined) => (text ?? '').replace(/,/g, '').trim();

describe('Pricing lines tab', () => {
  it('AC1 shows a Nickel section and a Cobalt section, each with its provisional row first and its final row second', () => {
    showPricing();
    const sections = screen.getAllByRole('region').map((s) => s.getAttribute('aria-label'));
    expect(sections).toEqual(['Nickel pricing lines', 'Cobalt pricing lines']);
    for (const metal of ['Nickel', 'Cobalt']) {
      const rows = bodyRows(within(section(`${metal} pricing lines`)).getByRole('table'));
      expect(rows.map((r) => within(r).getAllByRole('rowheader')[0]?.textContent)).toEqual([
        'Provisional',
        'Final',
      ]);
    }
  });

  it('AC1 a metal with only a final line still gets its own section; no pricing line says so', () => {
    showPricing({ lines: [coFinal] });
    const rows = bodyRows(within(section('Cobalt pricing lines')).getByRole('table'));
    expect(rows).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Nickel pricing lines' })).toBeNull();
    cleanup();
    showPricing({ lines: [] });
    expect(screen.getByText(/No pricing lines/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it("AC2 metal, market, reference, Buy/Sell and Physical/Paper are in the section heading, not table columns, with an 'Estimated QP' or 'QP fixed by contract' chip", () => {
    showPricing();
    const ni = section('Nickel pricing lines');
    expect(within(ni).getByRole('heading', { name: 'Nickel' })).toBeTruthy();
    expect(ni.textContent).toContain('LME · LME Nickel Cash · Buy · Physical');
    expect(within(ni).getByText('Estimated QP').className).toContain('line-tab__chip');
    const co = section('Cobalt pricing lines');
    expect(co.textContent).toContain('MB · MB Cobalt Low Grade · Buy · Physical');
    // The Co final QP is fixed by contract; its provisional QP is an estimate.
    expect(within(co).getByText('Estimated QP')).toBeTruthy();
    cleanup();
    showPricing({ lines: [coFinal] });
    expect(within(section('Cobalt pricing lines')).getByText('QP fixed by contract')).toBeTruthy();
    for (const table of screen.getAllByRole('table')) {
      const heads = within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent);
      expect(heads).toEqual([
        'Line',
        'Type',
        'QP month',
        'Start',
        'End',
        'Contained metal (kg)',
        'Price (USD/kg)',
        'Dates',
        'Hedging lines',
      ]);
      expect(heads.join('|')).not.toMatch(
        /Metal\b|Market|Reference|Buy|Sell|Physical|Paper|Payable/
      );
    }
  });

  it('AC2 the QP chip: estimated wins, a fixed month is fixed by contract, another confirmed rule says confirmed', () => {
    expect(qpChip([niFinal, niProvisional])).toBe('Estimated QP');
    expect(qpChip([coFinal])).toBe('QP fixed by contract');
    expect(qpChip([{ ...niFinal, qpEstimated: false }])).toBe('QP confirmed');
  });

  it('AC3 every row shows a price with its source; provisional rows show None; final rows link their non-zero count to the Hedging lines tab', () => {
    const onOpenTab = vi.fn();
    showPricing({ onOpenTab });
    const niRowsShown = bodyRows(within(section('Nickel pricing lines')).getByRole('table'));
    const coRowsShown = bodyRows(within(section('Cobalt pricing lines')).getByRole('table'));
    const priceCell = (row: HTMLElement) => row.querySelectorAll('td')[5]?.textContent ?? '';
    const hedgingCell = (row: HTMLElement) => row.querySelectorAll('td')[7] as HTMLElement;
    expect(priceCell(niRowsShown[0] as HTMLElement)).toBe('11.05000CALCULATED');
    expect(priceCell(niRowsShown[1] as HTMLElement)).toBe('11.51300INDICATIVE');
    expect(priceCell(coRowsShown[0] as HTMLElement)).toBe('30.50000CALCULATED');
    expect(priceCell(coRowsShown[1] as HTMLElement)).toBe('32.00000LAST KNOWN');
    for (const row of [niRowsShown[0], coRowsShown[0]] as HTMLElement[]) {
      expect(hedgingCell(row).textContent).toBe('None');
      expect(within(hedgingCell(row)).queryByRole('link')).toBeNull();
    }
    const niLink = within(hedgingCell(niRowsShown[1] as HTMLElement)).getByRole('link');
    expect(niLink.textContent).toBe('22 lines');
    expect(niLink.getAttribute('href')).toBe('?tab=hedging#hedging-lines-pl_ni');
    expect(hedgingCell(niRowsShown[1] as HTMLElement).textContent).toContain(
      '16,136.364 kg / quote day'
    );
    const coLink = within(hedgingCell(coRowsShown[1] as HTMLElement)).getByRole('link');
    expect(coLink.textContent).toBe('7 lines');
    expect(hedgingCell(coRowsShown[1] as HTMLElement).textContent).toContain(
      '5,071.429 kg / quote day'
    );
    fireEvent.click(niLink);
    expect(onOpenTab).toHaveBeenCalledWith('hedging', 'hedging-lines-pl_ni');
    expect(document.body.textContent).not.toMatch(/\b0 lines\b/);
  });

  it('AC3 a final line without hedging lines never says "0 lines" and has no link; a line with no price says NO PRICE', () => {
    showPricing({
      lines: [{ ...coFinal, hedgingLineCount: 0, price: null, priceStatus: 'UNPRICED' }],
    });
    const row = bodyRows(screen.getByRole('table'))[0] as HTMLElement;
    expect(row.textContent).not.toMatch(/0 lines/);
    expect(row.textContent).toContain('No lines yet');
    expect(within(row).queryByRole('link')).toBeNull();
    expect(row.querySelectorAll('td')[5]?.textContent).toBe('—NO PRICE');
  });

  it('AC3 the price source and kg per quote day rules', () => {
    expect(priceSource({ price: '1', priceStatus: 'KNOWN', qpEstimated: true })).toBe('CALCULATED');
    expect(priceSource({ price: '1', priceStatus: 'LAST_KNOWN', qpEstimated: true })).toBe(
      'INDICATIVE'
    );
    expect(priceSource({ price: '1', priceStatus: 'LAST_KNOWN', qpEstimated: false })).toBe(
      'LAST KNOWN'
    );
    expect(priceSource({ price: null, priceStatus: 'UNPRICED', qpEstimated: false })).toBe(
      'NO PRICE'
    );
    expect(kgPerQuoteDay('355000.00000', 22, 3)).toBe('16136.364');
    expect(kgPerQuoteDay('355000.00000', 0, 3)).toBeNull();
    expect(kgPerQuoteDay(null, 22, 3)).toBeNull();
  });

  it('AC4 each table sits in its own horizontal scroll wrapper; chips are inline and dates are nowrap cells', () => {
    showPricing();
    for (const table of screen.getAllByRole('table')) {
      const wrapper = table.parentElement as HTMLElement;
      expect(wrapper.className).toBe('line-tab__scroll');
      expect(wrapper.closest('section.line-tab__section')).toBeTruthy();
      const row = bodyRows(table)[1] as HTMLElement;
      const cells = row.querySelectorAll('td');
      for (const i of [1, 2, 3]) expect(cells[i]?.className).toBe('line-tab__date');
      expect(cells[6]?.className).toBe('line-tab__dates');
      // chips are inline spans in the flow of the cell, never layered over it
      for (const chip of row.querySelectorAll('.line-tab__chip, .badge')) {
        expect(chip.tagName).toBe('SPAN');
        expect((chip as HTMLElement).style.position).toBe('');
      }
    }
  });

  it('AC9 kg show quantity_display_decimals (default 3) and prices price_display_decimals (default 5)', () => {
    showPricing();
    const ni = section('Nickel pricing lines');
    expect(ni.textContent).toContain('355,000.000');
    expect(ni.textContent).toContain('11.51300');
    expect(ni.textContent).not.toContain('11.513000000000');
    cleanup();
    showPricing({ quantityDecimals: 1, priceDecimals: 2 });
    const changed = section('Nickel pricing lines');
    expect(changed.textContent).toContain('355,000.0');
    expect(changed.textContent).not.toContain('355,000.000');
    expect(changed.textContent).toContain('11.51INDICATIVE');
    expect(changed.textContent).toContain('16,136.4 kg / quote day');
  });
});

/** The subtotal or total row of a metal section, by its first cell. */
function rowOf(metal: string, label: RegExp): HTMLElement {
  const table = within(section(`${metal} hedging lines`)).getByRole('table');
  const row = within(table)
    .getAllByRole('row')
    .find((r) => label.test(r.querySelector('th')?.textContent ?? ''));
  if (!row) throw new Error(`no row ${String(label)} for ${metal}`);
  return row;
}
const cells = (row: HTMLElement) => [...row.querySelectorAll('th, td')].map((c) => c.textContent);
const toggleOf = (metal: string, label: 'Fixed' | 'Not yet fixed') =>
  within(rowOf(metal, new RegExp(`^${label}$`))).getByRole('button');
/** The shown quantities of the visible detail rows of a metal. */
function visibleQuantities(metal: string): string[] {
  const table = within(section(`${metal} hedging lines`)).getByRole('table');
  return [...table.querySelectorAll('tr.line-tab__detail')]
    .filter((r) => !(r.parentElement as HTMLElement).hidden)
    .map((r) => plain(r.querySelectorAll('td')[4]?.textContent));
}

describe('Hedging lines tab', () => {
  it('AC5 groups lines per metal under collapsed Fixed and Not yet fixed subtotals with a right-aligned Lines count and a kg total', () => {
    showHedging();
    expect(screen.getAllByRole('region').map((s) => s.getAttribute('aria-label'))).toEqual([
      'Nickel hedging lines',
      'Cobalt hedging lines',
    ]);
    const ni = section('Nickel hedging lines');
    expect(ni.textContent).toContain(
      'LME · LME Nickel Cash · QP 2019-01 (2019-01-02 – 2019-01-31) · 22 quote days'
    );
    expect(within(ni).getByText('Estimated QP')).toBeTruthy();
    expect(within(section('Cobalt hedging lines')).getByText('QP fixed by contract')).toBeTruthy();
    const heads = within(within(ni).getByRole('table'))
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(heads).toEqual([
      'Status / #',
      'Lines',
      'Quote date',
      'Buy/Sell',
      'Physical/Paper',
      'Quantity (kg)',
      'Price (USD/kg)',
    ]);
    const linesHead = within(ni).getByRole('columnheader', { name: 'Lines' });
    expect(linesHead.className).toBe('line-tab__num');
    // collapsed by default: no detail row is visible
    expect(visibleQuantities('Nickel')).toEqual([]);
    expect(visibleQuantities('Cobalt')).toEqual([]);
    for (const button of within(ni).getAllByRole('button')) {
      expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    expect(cells(rowOf('Nickel', /^Fixed$/))).toEqual(['Fixed', '0', '', '', '', '0.000', '—']);
    expect(cells(rowOf('Nickel', /^Not yet fixed$/)).slice(0, 6)).toEqual([
      'Not yet fixed',
      '22',
      '',
      '',
      '',
      '355,000.000',
    ]);
    const coFixed = rowOf('Cobalt', /^Fixed$/);
    expect(cells(coFixed).slice(0, 6)).toEqual(['Fixed', '4', '', '', '', '20,285.716']);
    expect(coFixed.querySelectorAll('td')[0]?.className).toBe('line-tab__num');
    expect(cells(coFixed)[6]).toBe('32.00000average');
    expect(cells(rowOf('Cobalt', /^Not yet fixed$/)).slice(0, 6)).toEqual([
      'Not yet fixed',
      '3',
      '',
      '',
      '',
      '15,214.284',
    ]);
    // the heading links back to the final pricing line on the Pricing lines tab
    const back = within(ni).getByRole('link', { name: /Final · AVG final · 355,000.000 kg/ });
    expect(back.getAttribute('href')).toBe('?tab=pricing#pricing-line-pl_ni');
  });

  it('AC6 clicking a subtotal row expands and collapses its detail rows; a subtotal with 0 lines cannot be expanded', () => {
    const onOpenTab = vi.fn();
    showHedging({ onOpenTab });
    const open = toggleOf('Nickel', 'Not yet fixed');
    expect(open.getAttribute('type')).toBe('button');
    fireEvent.click(open);
    expect(open.getAttribute('aria-expanded')).toBe('true');
    expect(visibleQuantities('Nickel')).toHaveLength(22);
    const controlled = document.getElementById(open.getAttribute('aria-controls') ?? '');
    expect(controlled?.hidden).toBe(false);
    fireEvent.click(open);
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(visibleQuantities('Nickel')).toEqual([]);
    expect(controlled?.hidden).toBe(true);
    // Ni has no fixed line: its Fixed subtotal is disabled and stays shut
    const empty = toggleOf('Nickel', 'Fixed');
    expect((empty as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(empty);
    expect(empty.getAttribute('aria-expanded')).toBe('false');
    expect(visibleQuantities('Nickel')).toEqual([]);
    // Each subtotal opens on its own
    fireEvent.click(toggleOf('Cobalt', 'Fixed'));
    expect(visibleQuantities('Cobalt')).toEqual(['5071.429', '5071.429', '5071.429', '5071.429']);
    fireEvent.click(toggleOf('Cobalt', 'Not yet fixed'));
    expect(visibleQuantities('Cobalt')).toHaveLength(7);
    // the link back to the pricing line uses the page's tab
    fireEvent.click(within(section('Cobalt hedging lines')).getByRole('link'));
    expect(onOpenTab).toHaveBeenCalledWith('pricing', 'pricing-line-pl_co');
  });

  it('AC7 each Total row shows the total lines and kg equal to the contained metal (Ni 22 / 355,000.000; Co 7 / 35,500.000), and the shown lines add up exactly', () => {
    showHedging();
    expect(cells(rowOf('Nickel', /^Total$/)).slice(0, 6)).toEqual([
      'Total',
      '22',
      '',
      '',
      '',
      '355,000.000',
    ]);
    expect(cells(rowOf('Cobalt', /^Total$/)).slice(0, 6)).toEqual([
      'Total',
      '7',
      '',
      '',
      '',
      '35,500.000',
    ]);
    for (const metal of ['Nickel', 'Cobalt']) {
      for (const label of ['Fixed', 'Not yet fixed'] as const) {
        const t = toggleOf(metal, label) as HTMLButtonElement;
        if (!t.disabled) fireEvent.click(t);
      }
    }
    const ni = visibleQuantities('Nickel');
    expect(ni.slice(0, 21)).toEqual(Array<string>(21).fill('16136.364'));
    expect(ni[21]).toBe('16136.356');
    const sum = (q: string[]) => q.reduce((acc, x) => add(acc, amount(x)), amount('0'));
    expect(equals(sum(ni), amount('355000.000'))).toBe(true);
    const co = visibleQuantities('Cobalt');
    expect(co[6]).toBe('5071.426');
    expect(equals(sum(co), amount('35500.000'))).toBe(true);
    // each subtotal is the sum of its own shown lines
    expect(equals(sum(co.slice(0, 4)), amount('20285.716'))).toBe(true);
    expect(equals(sum(co.slice(4)), amount('15214.284'))).toBe(true);
  });

  it('AC7 a reversed line and its reversal are listed but not counted, and they cancel out in the kg', () => {
    const original = niRows[3] as HedgingLineRow;
    const rows = [
      ...niRows.slice(0, 3),
      { ...original, reversed: true, status: 'KNOWN' as const },
      hedgingRow('pl_ni', 90, `-${original.quantityKg}`, 'KNOWN', {
        id: 'hl_rev',
        quoteDay: original.quoteDay,
        isReversal: true,
        reversesLineId: original.id,
      }),
      hedgingRow('pl_ni', 91, original.quantityKg, 'LAST_KNOWN', {
        id: 'hl_new',
        quoteDay: original.quoteDay,
      }),
      ...niRows.slice(4),
    ];
    showHedging({ lines: rows });
    expect(cells(rowOf('Nickel', /^Total$/)).slice(0, 6)).toEqual([
      'Total',
      '22',
      '',
      '',
      '',
      '355,000.000',
    ]);
    // the reversal goes with the KNOWN line it reverses: 2 rows, 0 active lines, net 0 kg
    expect(cells(rowOf('Nickel', /^Fixed$/)).slice(0, 6)).toEqual([
      'Fixed',
      '0',
      '',
      '',
      '',
      '0.000',
    ]);
    const fixed = toggleOf('Nickel', 'Fixed') as HTMLButtonElement;
    expect(fixed.disabled).toBe(false);
    fireEvent.click(fixed);
    expect(visibleQuantities('Nickel')).toEqual(['16136.364', '-16136.364']);
  });

  it('AC7 no hedging lines says so', () => {
    showHedging({ lines: [] });
    expect(screen.getByText('No hedging lines.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC9 kg show quantity_display_decimals (default 3) and prices price_display_decimals (default 5)', () => {
    showHedging();
    fireEvent.click(toggleOf('Cobalt', 'Fixed'));
    const coFixed = section('Cobalt hedging lines').querySelector('tr.line-tab__detail');
    expect(cells(coFixed as HTMLElement).slice(5)).toEqual(['5,071.429', '32.00000 KNOWN']);
    cleanup();
    showHedging({ quantityDecimals: 1, priceDecimals: 2 });
    expect(cells(rowOf('Nickel', /^Total$/))[5]).toBe('355,000.0');
    fireEvent.click(toggleOf('Cobalt', 'Fixed'));
    const changed = section('Cobalt hedging lines').querySelector('tr.line-tab__detail');
    expect(cells(changed as HTMLElement).slice(5)).toEqual(['5,071.4', '32.00 KNOWN']);
  });
});

/** The widths of a table's shared colgroup, in px. */
const colWidths = (table: HTMLElement) =>
  [...table.querySelectorAll('colgroup > col')].map((c) => (c as HTMLElement).style.width);
const headings = (table: HTMLElement) =>
  within(table)
    .getAllByRole('columnheader')
    .map((h) => h.textContent);

describe('Pricing lines column widths (6b1cfd21)', () => {
  it('AC1 every metal table on the Pricing lines tab renders the same colgroup, so each column starts at the same place', () => {
    showPricing();
    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(2);
    const expected = PRICING_COLUMNS.map((c) => `${c.width}px`);
    for (const table of tables) {
      expect(table.className).toContain('line-tab__table');
      expect(colWidths(table)).toEqual(expected);
      expect(headings(table)).toEqual(PRICING_COLUMNS.map((c) => c.label));
    }
    expect(PRICING_COLUMNS.map((c) => c.label)).toEqual([
      'Line',
      'Type',
      'QP month',
      'Start',
      'End',
      'Contained metal (kg)',
      'Price (USD/kg)',
      'Dates',
      'Hedging lines',
    ]);
  });

  it('AC2 the Type cell of every row is a wrapping cell in the fixed-width Type column, Nickel like Cobalt', () => {
    showPricing({
      ruleText: (l) =>
        l.metal === 'Nickel' && l.kind === 'final'
          ? 'First 10 business days of M of the holding title certificate'
          : 'Fixed month',
    });
    const typeWidth = `${PRICING_COLUMNS[1]?.width ?? 0}px`;
    for (const metal of ['Nickel', 'Cobalt']) {
      const table = within(section(`${metal} pricing lines`)).getByRole('table');
      expect(colWidths(table)[1]).toBe(typeWidth);
      for (const row of bodyRows(table)) {
        expect(row.querySelectorAll('td')[0]?.className).toBe('line-tab__type');
      }
    }
    const niFinalRow = bodyRows(within(section('Nickel pricing lines')).getByRole('table'))[1];
    expect(niFinalRow?.querySelector('.line-tab__type')?.textContent).toContain(
      'First 10 business days of M of the holding title certificate'
    );
  });

  it('AC3 the Hedging lines cell ("No lines yet", "7 lines") never wraps; dates stay nowrap cells', () => {
    showPricing({ lines: [{ ...niFinal, hedgingLineCount: 0 }, coFinal] });
    for (const table of screen.getAllByRole('table')) {
      const row = bodyRows(table)[0] as HTMLElement;
      const cellsOf = row.querySelectorAll('td');
      expect(cellsOf[7]?.className).toBe('line-tab__nowrap');
      for (const i of [1, 2, 3]) expect(cellsOf[i]?.className).toBe('line-tab__date');
    }
    expect(screen.getByText('No lines yet').closest('td')?.className).toBe('line-tab__nowrap');
    expect(screen.getByRole('link', { name: '7 lines' }).closest('td')?.className).toBe(
      'line-tab__nowrap'
    );
  });

  it('AC4 every table keeps its colgroup inside its own horizontal scroll wrapper', () => {
    showPricing();
    for (const table of screen.getAllByRole('table')) {
      expect((table.parentElement as HTMLElement).className).toBe('line-tab__scroll');
      expect(table.querySelectorAll('colgroup')).toHaveLength(1);
    }
  });

  it('AC5 every metal section of the Hedging lines tab renders the same colgroup', () => {
    showHedging();
    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      expect(colWidths(table)).toEqual(HEDGING_COLUMNS.map((c) => `${c.width}px`));
      expect(headings(table)).toEqual(HEDGING_COLUMNS.map((c) => c.label));
    }
  });
});
