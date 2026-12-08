import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hedgingUrl } from '../hedging/views';
import { call } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { drillDown, getMetalReports, ReportRowNotFoundError } from './report.server';
import { REPORT_ROWS } from './report';
import { processRun, startRun } from './runs.server';
import { appOn, RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';
import type { DrillDown } from './drill';

describe('Drill-down from the Metal Report', () => {
  let db: TestDb;
  let s: WorkbookScenario;
  let runId: string;

  beforeEach(async () => {
    db = await createTestDb();
    s = await workbookScenario(db);
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    await processRun(s.tenant, run.id);
    runId = run.id;
  });
  afterEach(async () => {
    await db.close();
  });

  const drill = async (metal: string, row: string): Promise<DrillDown> => {
    const found = await drillDown(s.tenant, runId, metal, row);
    if (!found) throw new Error('no drill-down');
    return found;
  };

  it('AC1 the contracts and lines behind a figure are listed, each linked to its contract and pricing line', async () => {
    const d = await drill('Nickel', 'purchases.deliveredFixed');
    expect(d.groups.map((g) => g.contractNumber)).toEqual(['PC000001']);
    const group = d.groups[0];
    expect(group?.contractUrl).toMatch(/^\/process\/purchasing\/contracts\//);
    expect(group?.entries.length).toBeGreaterThan(0);
    for (const e of group?.entries ?? []) {
      expect(e.pricingLineUrl).toBe(hedgingUrl({ pricingLineId: e.line.pricingLineId }));
      expect(e.line.metal).toBe('Nickel');
    }
    expect(group?.hedgingUrl).toBe(
      hedgingUrl({ contractId: group?.contractId ?? '', metal: 'Nickel' })
    );
    const sales = await drill('Nickel', 'sales.deliveredFixed');
    expect(sales.groups.map((g) => g.contractNumber)).toEqual(['SC000001']);
    expect(sales.groups[0]?.contractUrl).toMatch(/^\/process\/sales\/contracts\//);
  });

  it('AC1 a lot is linked when the line belongs to one', async () => {
    const d = await drill('Nickel', 'purchases.deliveredFixed');
    for (const e of d.groups.flatMap((g) => g.entries)) {
      if (e.line.lotId) expect(e.lotUrl).toContain(encodeURIComponent(e.line.lotId));
      else expect(e.lotUrl).toBeNull();
    }
  });

  it('AC2 for every row that is a sum of lines the listed lines add up to the figure shown', async () => {
    const reports = (await getMetalReports(s.tenant, runId))?.reports ?? [];
    let checked = 0;
    for (const report of reports) {
      for (const def of REPORT_ROWS) {
        if (!def.drill || def.drill.basis === 'derived') continue;
        const d = await drill(report.metal, def.key);
        expect(
          d.addsUp,
          JSON.stringify([report.metal, def.key, d.sum, d.row.kg, d.row.valueUsd])
        ).toBe(true);
        expect(d.sum.kg).toBe(d.row.kg);
        if (d.row.valueUsd !== null) expect(d.sum.valueUsd).toBe(d.row.valueUsd);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('AC2 contract totals add up to the sum of the figure', async () => {
    const d = await drill('Nickel', 'purchases.total');
    const kg = d.groups.reduce((acc, g) => acc + Number(g.kg), 0);
    expect(kg).toBeCloseTo(Number(d.row.kg), 4);
  });

  it('AC1 a derived figure says which rows it is worked out from', async () => {
    const d = await drill('Nickel', 'commitmentsBalance');
    expect(d.basis).toBe('derived');
    expect(d.addsUp).toBe(false);
    expect(d.derivedFrom.length).toBeGreaterThan(0);
  });

  it('AC1 the API serves the drill-down, refuses a row that does not exist and knows no foreign run', async () => {
    const a = await appOn(db);
    const get = (id: string, query: string) =>
      call(a.app, a.env, 'GET', `/api/valuation-runs/${id}/drill?${query}`, { cookie: a.cookie });
    const ok = await get(runId, 'metal=Nickel&row=purchases.total');
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as DrillDown).metal).toBe('Nickel');
    expect((await get(runId, 'metal=Nickel&row=nope')).status).toBe(404);
    expect((await get(runId, 'metal=Gold&row=purchases.total')).status).toBe(404);
    expect((await get('vr_nope', 'metal=Nickel&row=purchases.total')).status).toBe(404);
    expect((await get(runId, 'metal=Nickel')).status).toBe(400);
    await expect(drillDown(s.tenant, runId, 'Nickel', 'nope')).rejects.toBeInstanceOf(
      ReportRowNotFoundError
    );
  });
});
