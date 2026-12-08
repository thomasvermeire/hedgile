/**
 * Reconciliation of the Metal Report with the owner's Excel model (Hedgile_Hackaton_20261121.xlsx) at 05/05/2019.
 *
 * The events of the sheets PO (P118317) and SO (S118360) are loaded as contracts and hedging lines
 * (fixtures/workbook.ts, test-support.ts), a valuation run is made at 05/05/2019 and every figure of the sheet
 * "Metal Report" is compared with the report. `pnpm test` runs this file in CI, so a difference on any field
 * fails the CI run.
 *
 * Figures that cannot be the workbook's, and why (see also AGENTS.md):
 * - The workbook counts every event whatever its document date (the final invoice of 08/07/2019 counts at
 *   05/05/2019); Hedgile applies posting dates, so the final quantities are posted on 02/05/2019 here
 *   (see the contrast test).
 * - The workbook rounds the nickel it books to 2 decimals and the cobalt to 6 (columns BB and BC); Hedgile rounds
 *   quantities to 5. The test feeds the workbook's own BB and BC, which is the booking the sheet reports on.
 *   Worked out from the analysis alone, nickel would be 362,257.49499 kg (4,149,494.94 USD, 0.05 more).
 * - Cobalt differs by 0.000001 kg (22,629.25805 against 22,629.258051): the 5 decimals of the quantity unit.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generatePricingLines } from '../hedging/hedging.server';
import { createTestDb, type TestDb } from '../test/db';
import { WORKBOOK_EVENTS, WORKBOOK_METAL_REPORT } from './fixtures/workbook';
import { compareToWorkbook, TOLERANCE } from './reconcile';
import { getMetalReports } from './report.server';
import type { MetalReport } from './report';
import { processRun, startRun } from './runs.server';
import { RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';

async function reportsAt(s: WorkbookScenario, runDate = RUN_DATE): Promise<MetalReport[]> {
  const run = await startRun(s.tenant, { runDate });
  await processRun(s.tenant, run.id);
  return (await getMetalReports(s.tenant, run.id))?.reports ?? [];
}

const figure = (reports: MetalReport[], metal: string, key: string) =>
  reports.find((r) => r.metal === metal)?.rows.find((r) => r.key === key);

describe('Metal Report reconciled with the Excel model at 05/05/2019', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 loads the PO and SO events of the workbook and compares every field of the Metal Report', async () => {
    // the events of the two documents are the ones the sheets hold
    expect(WORKBOOK_EVENTS.PO[0]?.document).toBe('P118317');
    expect(WORKBOOK_EVENTS.SO[0]?.document).toBe('S118360');
    const s = await workbookScenario(db);
    const reports = await reportsAt(s);
    expect(reports.map((r) => r.metal)).toEqual(['Cobalt', 'Nickel']);

    let compared = 0;
    for (const metal of ['Cobalt', 'Nickel'] as const) {
      for (const figures of Object.values(WORKBOOK_METAL_REPORT[metal])) compared += figures.length;
    }
    // 35 rows per metal; kg, USD and USD/kg on most of them
    expect(compared).toBeGreaterThan(150);
    expect(compareToWorkbook(reports)).toEqual([]);
    expect(reports.every((r) => r.closingDate <= RUN_DATE)).toBe(true);
    expect(WORKBOOK_METAL_REPORT.date).toBe(RUN_DATE);
  });

  it('AC1 the figures of the epic: Ni purchases 362,257.49 kg and 4,149,494.89 USD, Co purchases 22,629.26 kg and 754,039.21 USD', async () => {
    const reports = await reportsAt(await workbookScenario(db));
    expect(figure(reports, 'Nickel', 'purchases.total')).toMatchObject({
      kg: '362257.49000',
      valueUsd: '4149494.89',
    });
    const co = figure(reports, 'Cobalt', 'purchases.total');
    expect(co).toMatchObject({ kg: '22629.25805', valueUsd: '754039.21' });
    expect(Number(co?.kg).toFixed(2)).toBe('22629.26');
  });

  it('AC1 a difference on any single field is found, naming the metal, row and field', async () => {
    const reports = await reportsAt(await workbookScenario(db));
    const changed = (metal: 'Cobalt' | 'Nickel', row: string, index: number, by: number) => {
      const copy = structuredClone(WORKBOOK_METAL_REPORT) as unknown as Record<
        string,
        Record<string, number[]>
      >;
      const figures = copy[metal]?.[row];
      if (!figures || figures[index] === undefined) throw new Error('no such figure');
      figures[index] += by;
      return copy;
    };
    expect(compareToWorkbook(reports, changed('Nickel', 'purchases.total', 0, 0.001))).toEqual([
      expect.objectContaining({ metal: 'Nickel', row: 'purchases.total', field: 'kg' }),
    ]);
    expect(compareToWorkbook(reports, changed('Cobalt', 'ending.currentFixed', 1, 0.01))).toEqual([
      expect.objectContaining({ metal: 'Cobalt', row: 'ending.currentFixed', field: 'valueUsd' }),
    ]);
    expect(compareToWorkbook(reports, changed('Nickel', 'openCurrentFixed', 2, 0.000002))).toEqual([
      expect.objectContaining({ metal: 'Nickel', row: 'openCurrentFixed', field: 'unitPrice' }),
    ]);
    // a figure the report does not have, and a metal it does not have
    expect(compareToWorkbook(reports.filter((r) => r.metal !== 'Cobalt')).length).toBeGreaterThan(
      0
    );
    // and a difference within what the sheet shows (kg to 5 decimals, USD to the cent) is no difference
    expect(compareToWorkbook(reports, changed('Nickel', 'purchases.total', 0, 0.000001))).toEqual(
      []
    );
    expect(TOLERANCE.valueUsd).toBeLessThan(0.01);
  });

  it('AC1 a change in the booked quantities moves the report away from the workbook', async () => {
    const s = await workbookScenario(db, { finalPostingDate: null });
    // the nickel worked out from the analysis alone (362 257.49499) instead of the booked 362 257.49
    await generatePricingLines(s.tenant, [
      {
        pricingLineId: s.purchase.nickelLineId,
        quantityKgMetal: '362257.49499',
        eventDate: '2018-12-13',
        postingDate: '2019-05-02',
      },
    ]);
    const reports = await reportsAt(s);
    expect(figure(reports, 'Nickel', 'purchases.total')).toMatchObject({
      kg: '362257.49499',
      valueUsd: '4149494.94',
    });
    expect(compareToWorkbook(reports).length).toBeGreaterThan(0);
  });

  it('AC1 the posting date rule differs from the workbook on purpose: a final invoice posted after 05/05/2019 does not count then', async () => {
    const s = await workbookScenario(db, { finalPostingDate: '2019-07-08' });
    const reports = await reportsAt(s);
    expect(figure(reports, 'Nickel', 'purchases.total')?.kg).not.toBe('362257.49000');
    expect(compareToWorkbook(reports).length).toBeGreaterThan(0);
  });

  it('AC2 the reconciliation runs with pnpm test, which the CI workflow runs on every push and pull request', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(ci).toMatch(/push:\s*\n\s*branches: \[main\]/);
    expect(ci).toMatch(/pull_request:/);
    // the workflow runs the package's own `test` script, and fails the job when it fails
    expect(ci).toMatch(/\n\s*step test\n/);
    expect(ci).toContain('"$PM" run "$1"');
    expect(ci).not.toMatch(/continue-on-error/);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: { test: string } };
    expect(pkg.scripts.test).toBe('vitest run');
    // vitest picks this file up: src/**/*.test.ts, and no test of it is skipped
    const config = readFileSync('vitest.config.ts', 'utf8');
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}']");
    expect(config).not.toMatch(/exclude: \[[^\]]*valuation/);
    const self = readFileSync('src/valuation/reconcile.server.test.ts', 'utf8');
    expect(self).not.toMatch(/\b(it|describe|test)\.(skip|todo|only)\(/);
  });
});
