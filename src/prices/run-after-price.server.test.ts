import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { call } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import type { ValuationRun } from '../valuation/runs';
import { appOn, workbookScenario } from '../valuation/test-support';

const NICKEL = 'ref_lme_ni_cash';

describe('run the valuation straight after entering a price', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = await createTestDb();
    await workbookScenario(db);
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 + AC2 saving a January 2019 price and running on its date: the run date is the price date', async () => {
    const day = (
      await db.first<{ day: string }>(
        `SELECT price_date AS day FROM prices WHERE metal_reference_id = $1 AND price_date LIKE '2019-01-%'
          ORDER BY price_date LIMIT 1`,
        [NICKEL]
      )
    )?.day as string;
    await db.execute('DELETE FROM prices WHERE metal_reference_id = $1 AND price_date = $2', [
      NICKEL,
      day,
    ]);
    const a = await appOn(db);
    const saved = await call(a.app, a.env, 'POST', `/api/market-data/metals/${NICKEL}/prices`, {
      cookie: a.cookie,
      body: { date: day, value: '12000', postingDate: day },
    });
    expect(saved.status).toBe(201);

    // what the offer does when clicked: a run whose run date is the date of the price just saved
    const started = await call(a.app, a.env, 'POST', '/api/valuation-runs', {
      cookie: a.cookie,
      body: { runDate: day },
    });
    expect(started.status).toBe(202);
    const { run } = (await started.json()) as { run: ValuationRun };
    expect(run.runDate).toBe(day);
    expect(run.status).toBe('queued');
    await a.flush();
    const done = await db.first<{ status: string; run_date: string }>(
      'SELECT status, run_date FROM valuation_runs WHERE id = $1',
      [run.id]
    );
    expect(done).toEqual({ status: 'done', run_date: day });
  });
});
