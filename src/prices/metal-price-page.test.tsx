// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Form, RouterProvider, createMemoryRouter, useLoaderData } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import * as metalRoute from '../routes/market-data.metal';
import { monthlyAverages, type MonthlyAverage } from './averages';
import { PriceChart } from './PriceChart';
import { PriceEntryRow } from './PriceEntryRow';
import { PriceMonthTiles } from './PriceMonthTiles';
import { PriceTable } from './PriceTable';
import { priceToKg } from './price-units';
import type { PricePage, PriceRow } from './types';

afterEach(cleanup);

const css = readFileSync('src/styles/app.css', 'utf8');
/** The body of the first rule in app.css whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.lastIndexOf(`\n${selector} {`);
  expect(start, `${selector} in app.css`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

const DEC_NOW = new Date(2018, 11, 15); // 15 Dec 2018, local time
const averages: MonthlyAverage[] = [
  { month: '2018-12', average: '14.0290', count: 7 },
  { month: '2018-11', average: '17.4885', count: 9 },
];

function row(date: string, value: string, over: Partial<PriceRow> = {}): PriceRow {
  return {
    id: `p_${date}`,
    date,
    value,
    valueKg: priceToKg(value, 'lb'),
    sourceType: 'upload',
    postingDate: '2026-12-09',
    systemDate: '2026-12-09T13:08:00.000Z',
    review: null,
    enteredBy: null,
    adjustment: null,
    ...over,
  };
}

describe('AC1 month tiles', () => {
  it('AC1: shows the current month to date against the previous month, equal to the Monthly average card', () => {
    render(<PriceMonthTiles averages={averages} unitLabel="USD/lb" now={DEC_NOW} />);
    const current = screen.getByRole('region', { name: 'Current month average · Dec 2018' });
    expect(within(current).getByText('14.0290')).toBeInTheDocument();
    expect(within(current).getByText('▼ 19.8% vs Nov')).toBeInTheDocument();
    expect(within(current).getByText('Month to date · 7 prices')).toBeInTheDocument();
    const previous = screen.getByRole('region', { name: 'Previous month average · Nov 2018' });
    expect(within(previous).getByText('17.4885')).toBeInTheDocument();
    expect(within(previous).getByText('Full month · 9 prices')).toBeInTheDocument();
    expect(within(previous).queryByText(/%/)).toBeNull();
  });

  it('AC1: the tile figures are those of monthlyAverages (exact decimals, rounded once)', () => {
    const rows = ['2018-12-03', '2018-12-04'].map((d, i) => ({
      date: d,
      valueKg: priceToKg(i === 0 ? '14.0000' : '14.0001', 'lb'),
    }));
    const [dec] = monthlyAverages(rows, 'lb');
    render(<PriceMonthTiles averages={dec ? [dec] : []} unitLabel="USD/lb" now={DEC_NOW} />);
    expect(screen.getByText(dec?.average ?? 'x')).toBeInTheDocument();
  });
});

describe('AC2 a month without prices', () => {
  it('AC2: says No prices yet and shows no change figure', () => {
    render(<PriceMonthTiles averages={averages} unitLabel="USD/lb" now={new Date(2019, 1, 10)} />);
    expect(screen.getAllByText('No prices yet')).toHaveLength(2);
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByText(/▲|▼/)).toBeNull();
  });

  it('AC2: a current month with prices but an empty previous month has no change figure either', () => {
    render(
      <PriceMonthTiles
        averages={[{ month: '2018-12', average: '14.0290', count: 7 }]}
        unitLabel="USD/lb"
        now={DEC_NOW}
      />
    );
    expect(screen.getByText('14.0290')).toBeInTheDocument();
    expect(screen.getByText('No prices yet')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).toBeNull();
  });
});

describe('AC3 the tile follows an added price', () => {
  it('AC3: after the add action the loader runs again and the tile shows the new count, without a reload', async () => {
    let current: MonthlyAverage[] = [{ month: '2018-12', average: '14.0000', count: 1 }];
    function Page() {
      const data = useLoaderData() as MonthlyAverage[];
      return (
        <>
          <PriceMonthTiles averages={data} unitLabel="USD/lb" now={DEC_NOW} />
          <Form method="post">
            <button type="submit">Add price</button>
          </Form>
        </>
      );
    }
    const router = createMemoryRouter(
      [
        {
          path: '/',
          Component: Page,
          loader: () => current,
          action: () => {
            current = [{ month: '2018-12', average: '14.5000', count: 2 }];
            return null;
          },
        },
      ],
      { initialEntries: ['/'] }
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('Month to date · 1 price')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add price' }));
    expect(await screen.findByText('Month to date · 2 prices')).toBeInTheDocument();
    expect(screen.getByText('14.5000')).toBeInTheDocument();
  });
});

describe('AC4 the add-price row', () => {
  const entry = { nextDate: '2018-12-17', today: '2026-12-09', testMode: false };

  function renderTable() {
    return render(
      <>
        <form id="f" />
        <PriceTable
          prices={[row('2018-12-14', '13.8346')]}
          unitLabel="USD/lb"
          entryRow={<PriceEntryRow formId="f" entry={entry} unitLabel="USD/lb" />}
        />
      </>
    );
  }

  it('AC4: is the first row of the table, with the posting date starting on today', () => {
    renderTable();
    const first = screen.getAllByRole('row')[1] as HTMLElement;
    const date = within(first).getByLabelText('Date of the new price');
    expect(date).toHaveValue('17 Dec 2018');
    expect(within(first).getByLabelText('Posting date')).toHaveValue('09 Dec 2026');
    expect(within(first).getByRole('button', { name: 'Add price' })).toBeInTheDocument();
    expect(screen.getAllByRole('row')[2]).toHaveTextContent('14 Dec 2018');
  });

  it('AC4: the three inputs share one style: the price font, 14 px, tabular figures, 40 px high', () => {
    renderTable();
    const inputs = [
      screen.getByLabelText('Date of the new price'),
      screen.getByLabelText('New price (USD/lb)'),
      screen.getByLabelText('Posting date'),
    ];
    for (const input of inputs) expect(input).toHaveClass('mp-input');
    const shared = rule('.mp-input');
    expect(shared).toContain('font: inherit');
    expect(shared).toContain('font-size: 14px');
    expect(shared).toContain('font-variant-numeric: tabular-nums');
    expect(shared).toContain('min-height: 40px');
    expect(rule('.mp-table .mp-num')).toContain('font-variant-numeric: tabular-nums');
    expect(rule('.mp-input--price')).toContain('text-align: right');
  });
});

describe('AC5 and AC6 hand-changed prices', () => {
  const prices = [
    row('2018-12-12', '13.8346', {
      adjustment: { originalValue: '13.9000', by: 'T. Vermeire', at: '2026-12-09T13:08:00.000Z' },
    }),
    row('2018-12-07', '13.8346', {
      sourceType: 'manual',
      enteredBy: 'T. Vermeire',
      systemDate: '2026-12-09T09:00:00.000Z',
    }),
    row('2018-12-05', '13.8346'),
  ];

  it('AC5: an adjusted price has an amber row, a bold amber price and the Adjusted chip with was <original> · <user>, <date>', () => {
    render(<PriceTable prices={prices} unitLabel="USD/lb" />);
    const tr = screen.getByText('12 Dec 2018').closest('tr') as HTMLElement;
    expect(tr).toHaveClass('mp-row--hand');
    expect(tr).toHaveAttribute('data-hand', 'adjusted');
    expect(within(tr).getByText('Adjusted')).toHaveClass('mp-chip--hand');
    expect(tr.querySelector('.mp-chip--hand svg')).not.toBeNull(); // the pencil
    expect(tr).toHaveTextContent('was 13.9000 · T. Vermeire, 09 Dec 2026');
    expect(rule('.mp-table tr.mp-row--hand td')).toContain('background: #fff8e6');
    const price = rule(
      '.mp-table tr.mp-row--hand .mp-price,\n.mp-table tr.mp-row--hand .mp-price .provenance__figure'
    );
    expect(price).toContain('font-weight: 700');
    expect(price).toContain('color: #7a4f00');
    expect(rule('.mp-chip--hand')).toContain('background: #fdecc8');
  });

  it('AC6: a manual price has the same highlight, the Manual chip and <user>, <date entered>', () => {
    render(<PriceTable prices={prices} unitLabel="USD/lb" />);
    const tr = screen.getByText('07 Dec 2018').closest('tr') as HTMLElement;
    expect(tr).toHaveClass('mp-row--hand');
    expect(within(tr).getByText('Manual')).toHaveClass('mp-chip--hand');
    expect(tr).toHaveTextContent('T. Vermeire, 09 Dec 2026');
    expect(tr).not.toHaveTextContent('was');
  });

  it('AC5: an uploaded price nobody changed keeps the plain Upload chip and no highlight', () => {
    render(<PriceTable prices={prices} unitLabel="USD/lb" />);
    const tr = screen.getByText('05 Dec 2018').closest('tr') as HTMLElement;
    expect(tr).not.toHaveClass('mp-row--hand');
    const chip = within(tr).getByText('Upload');
    expect(chip).toHaveClass('mp-chip');
    expect(chip).not.toHaveClass('mp-chip--hand');
  });
});

describe('AC8 dates, axis and change', () => {
  const points = [
    ['2018-09-28', '20.18'],
    ['2018-10-15', '18.5'],
    ['2018-11-15', '15.2'],
    ['2018-12-28', '14.52'],
  ].map(([date, value]) => ({ date: date as string, value: value as string }));

  it('AC8: the chart range is DD Mon YYYY – DD Mon YYYY and the axis has month names', () => {
    const { container } = render(<PriceChart points={points} unitLabel="USD/lb" />);
    expect(screen.getByTestId('chart-view')).toHaveTextContent('28 Sep 2018 – 28 Dec 2018');
    const axis = [...container.querySelectorAll('text.mp-chart__tick')]
      .map((t) => t.textContent ?? '')
      .filter((t) => /^[A-Z][a-z]{2} \d{4}$/.test(t));
    expect(axis).toEqual(expect.arrayContaining(['Oct 2018', 'Nov 2018', 'Dec 2018']));
    expect(screen.getByRole('tab', { name: '3M' })).toHaveAttribute('aria-selected', 'true');
  });

  it('AC8: the table shows DD Mon YYYY and the change as an arrow with the difference', () => {
    render(
      <PriceTable
        prices={[
          row('2018-12-05', '13.8346'),
          row('2018-11-30', '14.5150'),
          row('2018-12-14', '13.8346'),
          row('2018-12-19', '14.0614'),
        ]}
        unitLabel="USD/lb"
      />
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('19 Dec 2018');
    expect(rows[0]).toHaveTextContent('▲ 0.2268');
    const dec5 = screen.getByText('05 Dec 2018').closest('tr') as HTMLElement;
    expect(dec5).toHaveTextContent('▼ 0.6804');
    expect(dec5).not.toHaveTextContent('2018-12-05');
  });
});

describe('AC9 bottom cards and upload', () => {
  const page: PricePage = {
    reference: {
      id: 'ref_mb',
      metal: 'Cobalt',
      name: 'Metal Bulletin Low Grade Low (MBLL)',
      source: 'MB',
      unit: 'lb',
    },
    unitLabel: 'USD/lb',
    source: null,
    prices: [row('2018-12-14', '13.8346')],
    averages,
    entry: { nextDate: '2018-12-17', today: '2026-12-09', testMode: false },
  };

  function renderPage() {
    const router = createMemoryRouter(
      [{ path: '/', Component: metalRoute.default, loader: () => page }],
      { initialEntries: ['/'] }
    );
    return render(<RouterProvider router={router} />);
  }

  it('AC9: Monthly average and Import and export sit side by side in one grid row', async () => {
    const { container } = renderPage();
    const monthly = await screen.findByRole('region', { name: 'Monthly averages' });
    const files = screen.getByRole('region', { name: 'Import and export' });
    const bottom = container.querySelector('.mp-bottom') as HTMLElement;
    expect(bottom).toContainElement(monthly);
    expect(bottom).toContainElement(files);
    expect(bottom.children).toHaveLength(2);
    expect(rule('.mp-bottom')).toContain('display: grid');
    expect(within(monthly).getByText('Dec 2018')).toBeInTheDocument();
    expect(within(files).getByText('Drop a price file here', { exact: false })).toBeInTheDocument();
    expect(within(files).getByRole('link', { name: 'Download MBLL' })).toBeInTheDocument();
  });

  it('AC9: Upload is disabled until a file is chosen', async () => {
    renderPage();
    const upload = await screen.findByRole('button', { name: 'Upload' });
    expect(upload).toBeDisabled();
    const file = new File(['Date\n'], 'prices.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('Price file'), { target: { files: [file] } });
    expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled();
    expect(screen.getByText('Chosen: prices.csv')).toBeInTheDocument();
  });
});
