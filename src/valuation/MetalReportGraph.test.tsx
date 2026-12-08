// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunLine } from './lines';
import { graphBars, MetalReportGraph } from './MetalReportGraph';
import { MetalReportPage } from './MetalReportPage';
import { buildMetalReport } from './report';
import type { ValuationRun } from './runs';

let n = 0;
function line(over: Partial<RunLine> & Pick<RunLine, 'side' | 'quantityKg'>): RunLine {
  n += 1;
  return {
    id: `l${n}`,
    hedgingLineId: `h${n}`,
    pricingLineId: 'pl',
    contractId: 'c',
    contractNumber: 'PC000001',
    itemId: 'it',
    lotId: null,
    lotNumber: null,
    lineKind: 'physical',
    metal: 'Nickel',
    referenceId: 'ref',
    quoteDay: '2019-01-02',
    deliveryDate: '2018-12-13',
    delivered: true,
    fixed: true,
    price: '10',
    closingPrice: '12',
    isReversal: false,
    storedStatus: 'KNOWN',
    ...over,
  };
}
const reportOf = (lines: RunLine[]) =>
  buildMetalReport({
    metal: 'Nickel',
    closingRate: '12',
    closingDate: '2019-05-03',
    method: 'WAVG',
    lines,
  });

const run = (id: string, number: string): ValuationRun => ({
  id,
  number,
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
});

afterEach(cleanup);

describe('Metal Report graph', () => {
  const purchases = reportOf([
    line({ side: 'buy', quantityKg: '1000' }),
    line({ side: 'sell', quantityKg: '400' }),
    line({ side: 'buy', quantityKg: '300', delivered: false }),
    line({ side: 'sell', quantityKg: '700', delivered: false }),
  ]);

  it('AC1 stacks purchases (current & fixed, commitments, short position) against sales for the metal', () => {
    const [buy, sell] = graphBars(purchases);
    expect(buy?.name).toBe('Purchases');
    expect(sell?.name).toBe('Sales');
    expect(buy?.segments.map((s) => [s.key, s.kg])).toEqual([
      ['currentFixed', 600],
      ['purchaseCommitmentsPhysical', 300],
    ]);
    expect(sell?.segments.map((s) => [s.key, s.kg])).toEqual([
      ['salesCommitmentsPhysical', 700],
      ['longPosition', 200],
    ]);
    // the stacks sit on top of each other
    expect(buy?.segments.map((s) => [s.from, s.to])).toEqual([
      [0, 600],
      [600, 900],
    ]);
  });

  it('AC1 draws a bar per side with one rectangle per stack and a legend', () => {
    const { container, getByText } = render(<MetalReportGraph report={purchases} />);
    expect(container.querySelectorAll('[data-bar]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-bar="Purchases"] rect')).toHaveLength(2);
    expect(
      container.querySelector('rect[data-segment="currentFixed"]')?.getAttribute('data-kg')
    ).toBe('600');
    expect(getByText('Purchase Commitments (Physical)')).toBeTruthy();
  });

  it('AC1 a short position goes below the axis', () => {
    const short = reportOf([
      line({ side: 'buy', quantityKg: '100' }),
      line({ side: 'sell', quantityKg: '400' }),
    ]);
    const [buy] = graphBars(short);
    const below = buy?.segments.find((s) => s.key === 'shortPosition');
    expect(below).toMatchObject({ kg: -300, from: 0, to: -300 });
  });

  it('AC2 the graph follows the selected run: another run shows its own figures', () => {
    const other = reportOf([line({ side: 'buy', quantityKg: '50' })]);
    const a = run('vr_1', 'VR000001');
    const b = run('vr_2', 'VR000002');
    const view = render(
      <MetalReportPage runs={[b, a]} selected={{ run: a, reports: [purchases] }} />
    );
    const kg = () =>
      view.container.querySelector('rect[data-segment="currentFixed"]')?.getAttribute('data-kg');
    expect(kg()).toBe('600');
    view.rerender(<MetalReportPage runs={[b, a]} selected={{ run: b, reports: [other] }} />);
    expect(kg()).toBe('50');
  });
});
