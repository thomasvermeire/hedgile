import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getProvenance } from '../provenance/provenance.server';
import { call } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { WORKBOOK_METAL_REPORT } from './fixtures/workbook';
import { compareToWorkbook } from './reconcile';
import { getMetalReports } from './report.server';
import { REPORT_ROWS, type MetalReport } from './report';
import { processRun, startRun } from './runs.server';
import type { ValuationRun } from './runs';
import { appOn, RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';

describe('Metal Report of a run', () => {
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

  const reports = async (): Promise<MetalReport[]> =>
    (await getMetalReports(s.tenant, runId))?.reports ?? [];

  it('AC3 at 05/05/2019 with the Excel case every figure of the Metal Report matches the reference sheet', async () => {
    const found = await reports();
    expect(found.map((r) => r.metal)).toEqual(['Cobalt', 'Nickel']);
    expect(compareToWorkbook(found)).toEqual([]);
    const ni = found.find((r) => r.metal === 'Nickel');
    const co = found.find((r) => r.metal === 'Cobalt');
    const fig = (r: MetalReport | undefined, key: string) => r?.rows.find((x) => x.key === key);
    expect(fig(ni, 'purchases.total')).toMatchObject({
      kg: '362257.49000',
      valueUsd: '4149494.89',
    });
    expect(fig(co, 'purchases.total')).toMatchObject({ kg: '22629.25805', valueUsd: '754039.21' });
    expect(ni?.closingRate).toBe(`${WORKBOOK_METAL_REPORT.closingRate.Nickel.toFixed(6)}`);
    expect(co?.closingRate).toBe(`${WORKBOOK_METAL_REPORT.closingRate.Cobalt.toFixed(6)}`);
  });

  it('AC1 the graph data of each metal is the sheet graph data at 05/05/2019', async () => {
    for (const r of await reports()) {
      const want = WORKBOOK_METAL_REPORT.graph[r.metal as 'Cobalt' | 'Nickel'];
      const got = (stacks: { key: string; kg: string }[]) =>
        Object.fromEntries(stacks.map((s) => [s.key, Number(s.kg)]));
      expect(got(r.graph.purchases)).toEqual(want.purchases);
      expect(got(r.graph.sales)).toEqual({
        ...want.sales,
        longPosition: Math.round(want.sales.longPosition),
      });
    }
  });

  it('AC1 the report of each metal has every row of the sheet and uses the valuation method of the company (WAVG)', async () => {
    for (const r of await reports()) {
      expect(r.rows.map((x) => x.key)).toEqual(REPORT_ROWS.map((x) => x.key));
      expect(r.method).toBe('WAVG');
    }
  });

  it('AC2 every calculated figure has its provenance: the formula and the inputs it was worked out from', async () => {
    const p = await getProvenance(s.tenant, 'valuation_run', runId, 'Nickel.ending.currentFixed');
    expect(p?.latest).toMatchObject({ trigger: 'market', mode: 'automatic', userId: 'u_hedge' });
    expect(p?.latest.value).toBe('217354.49000 kg | 2489696.89 USD | 11.454545 USD/kg');
    expect(p?.latest.formula).toContain('WAVG');
    expect(p?.latest.inputs).toEqual(
      expect.arrayContaining([
        { name: 'run date', value: RUN_DATE },
        { name: 'metal', value: 'Nickel' },
      ])
    );
    for (const r of await reports()) {
      for (const row of r.rows) {
        expect(
          await getProvenance(s.tenant, 'valuation_run', runId, `${r.metal}.${row.key}`)
        ).not.toBeNull();
      }
    }
  });

  it('AC2 the report is the run as it was: later changes to prices do not move it', async () => {
    const before = await reports();
    await db.execute("UPDATE prices SET value = 99 WHERE organisation_id = 'org_hedgile'");
    expect(await reports()).toEqual(before);
  });

  it('AC1 the API serves the report of a done run, refuses a run that is not done and knows no foreign run', async () => {
    const a = await appOn(db);
    const get = (id: string) =>
      call(a.app, a.env, 'GET', `/api/valuation-runs/${id}/report`, { cookie: a.cookie });
    const ok = await get(runId);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { run: ValuationRun; reports: MetalReport[] };
    expect(body.run.runDate).toBe(RUN_DATE);
    expect(body.reports.map((r) => r.metal)).toEqual(['Cobalt', 'Nickel']);
    const queued = await startRun(s.tenant, { runDate: RUN_DATE });
    const notReady = await get(queued.id);
    expect(notReady.status).toBe(409);
    expect(((await notReady.json()) as { error: string }).error).toBe('not_ready');
    expect((await get('vr_nope')).status).toBe(404);
  });
});
