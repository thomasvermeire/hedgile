import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import { RUN_DATE, workbookScenario } from './test-support';

/**
 * A valuation run is processed in the request that starts it (`waitUntil`) or in the page's poke, and on
 * Cloudflare every database call there counts towards the Worker's subrequest limit. The run's calls must
 * not grow with the size of the book: lines are written in at most MAX_CHUNKS chunks.
 */
describe('a valuation run stays within the Worker subrequest limit, however large the book', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = await createTestDb();
    await workbookScenario(db);
  });
  afterEach(async () => {
    await db.close();
  });

  /** Copies every hedging line `times` times (new ids), so the book is that much larger. */
  const growBook = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await db.execute(
        `INSERT INTO metal_hedging_lines (id, organisation_id, pricing_line_id, lot_id, quote_day, quantity_kg,
                                          price, price_status, price_date, is_reversal, backtrading, posting_date)
         SELECT id || '_x' || $1::text, organisation_id, pricing_line_id, lot_id, quote_day, quantity_kg,
                price, price_status, price_date, FALSE, backtrading, posting_date
           FROM metal_hedging_lines WHERE is_reversal = FALSE AND id NOT LIKE '%\\_x%'`,
        [String(i)]
      );
    }
  };

  const startRun = async () => {
    const counted = countingDb(db);
    const queued: Array<() => Promise<unknown>> = [];
    const env = createTestEnv();
    const app = createApp({
      db: () => counted,
      now: () => new Date('2026-12-08T10:00:00Z'),
      runInBackground: (task) => {
        queued.push(task);
      },
    });
    const cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
    const res = await call(app, env, 'POST', '/api/valuation-runs', {
      cookie,
      body: { runDate: RUN_DATE, postingDate: RUN_DATE, scope: {} },
    });
    expect(res.status).toBe(202);
    // The background work runs in the same Worker request, so its calls count with it.
    while (queued.length > 0) await (queued.shift() as () => Promise<unknown>)();
    const { run } = (await res.json()) as { run: { id: string } };
    const done = await db.first<{ status: string; total: number }>(
      'SELECT status, progress_total AS total FROM valuation_runs WHERE id = $1',
      [run.id]
    );
    return { calls: counted.calls, status: done?.status, total: done?.total ?? 0 };
  };

  it('starting and processing a run on a small and a 20 times larger book use the same number of calls', async () => {
    const small = await startRun();
    expect(small.status).toBe('done');
    expect(small.calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);

    await growBook(20);
    const large = await startRun();
    expect(large.status).toBe('done');
    expect(large.total).toBeGreaterThan(small.total * 10);
    expect(large.total).toBeGreaterThan(1000);
    expect(large.calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(large.calls - small.calls).toBeLessThanOrEqual(9);
  });
});
