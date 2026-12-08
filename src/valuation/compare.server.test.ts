import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { refreshPrices } from '../hedging/hedging.server';
import { call } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import type { RunComparison } from './compare';
import { compareValuationRuns } from './compare.server';
import { RunNotReadyError } from './report.server';
import { processRun, startRun } from './runs.server';
import { appOn, RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';

const NICKEL = 'ref_lme_ni_cash';

describe('compare valuation runs', () => {
  let db: TestDb;
  let s: WorkbookScenario;
  let before: string;
  let after: string;

  beforeEach(async () => {
    db = await createTestDb();
    s = await workbookScenario(db);
    const nickelLine = s.purchase.nickelLineId;
    const days = (
      await db.query<{ day: string }>(
        'SELECT DISTINCT quote_day AS day FROM metal_hedging_lines WHERE pricing_line_id = $1',
        [nickelLine]
      )
    ).map((r) => r.day);
    // The state before the prices of those days came in: LAST KNOWN lines, and their quotes are not there yet.
    await db.execute(
      'ALTER TABLE metal_hedging_lines DISABLE TRIGGER metal_hedging_lines_frozen_update'
    );
    await db.execute(
      "UPDATE metal_hedging_lines SET price_status = 'LAST_KNOWN' WHERE pricing_line_id = $1",
      [nickelLine]
    );
    await db.execute(
      'ALTER TABLE metal_hedging_lines ENABLE TRIGGER metal_hedging_lines_frozen_update'
    );
    const saved = await db.query<{ id: string; price_date: string; value: string }>(
      `SELECT id, price_date, value::text AS value FROM prices
        WHERE organisation_id = 'org_hedgile' AND price_date = ANY($1::text[]) AND metal_reference_id = $2`,
      [days, NICKEL]
    );
    await db.execute(
      `DELETE FROM prices WHERE organisation_id = 'org_hedgile' AND price_date = ANY($1::text[])
         AND metal_reference_id = $2`,
      [days, NICKEL]
    );
    before = (await processRun(s.tenant, (await startRun(s.tenant, { runDate: RUN_DATE })).id)).id;
    for (const p of saved) {
      await db.execute(
        `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
         VALUES ($1, 'org_hedgile', $2, $3, $4, 'manual', $3)`,
        [p.id, NICKEL, p.price_date, p.value]
      );
    }
    await refreshPrices(s.tenant, nickelLine);
    after = (await processRun(s.tenant, (await startRun(s.tenant, { runDate: RUN_DATE })).id)).id;
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 lists the lines that went from LAST KNOWN to KNOWN between two runs, with old and new price', async () => {
    const result = (await compareValuationRuns(s.tenant, before, after)) as RunComparison;
    expect(result.becameKnown.length).toBeGreaterThan(0);
    expect(result.becameKnown.every((l) => l.metal === 'Nickel')).toBe(true);
    for (const line of result.becameKnown) {
      const stored = await db.first<{ value: string }>(
        `SELECT value::text AS value FROM prices WHERE metal_reference_id = $1
           AND price_date = $2 AND organisation_id = 'org_hedgile'`,
        [NICKEL, line.quoteDay]
      );
      expect(Number(line.newPrice)).toBeCloseTo(Number(stored?.value), 9);
      expect(line.oldPrice).not.toBe(line.newPrice);
    }
    const reverse = (await compareValuationRuns(s.tenant, after, before)) as RunComparison;
    expect(reverse.becameKnown).toEqual([]);
  });

  it('AC2 shows the exposure difference per metal; a metal that did not change shows zero', async () => {
    const result = (await compareValuationRuns(s.tenant, before, after)) as RunComparison;
    expect(result.exposure.map((m) => m.metal)).toEqual(['Cobalt', 'Nickel']);
    const cobalt = result.exposure.find((m) => m.metal === 'Cobalt');
    expect(
      cobalt?.rows.every((r) => Number(r.differenceKg) === 0 && Number(r.differenceValueUsd) === 0)
    ).toBe(true);
    const nickel = result.exposure.find((m) => m.metal === 'Nickel');
    expect(nickel?.rows.some((r) => Number(r.differenceValueUsd) !== 0)).toBe(true);
  });

  it('AC1 the API compares two runs, refuses one that is not done and knows no foreign run', async () => {
    const a = await appOn(db);
    const get = (query: string) =>
      call(a.app, a.env, 'GET', `/api/valuation-runs/compare${query}`, { cookie: a.cookie });
    const ok = await get(`?from=${before}&to=${after}`);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as RunComparison).becameKnown.length).toBeGreaterThan(0);
    const queued = await startRun(s.tenant, { runDate: RUN_DATE });
    expect((await get(`?from=${before}&to=${queued.id}`)).status).toBe(409);
    expect((await get(`?from=${before}&to=vr_nope`)).status).toBe(404);
    expect((await get('')).status).toBe(400);
    await expect(compareValuationRuns(s.tenant, before, queued.id)).rejects.toBeInstanceOf(
      RunNotReadyError
    );
  });
});
