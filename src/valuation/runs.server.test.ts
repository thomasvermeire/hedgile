import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Tenant } from '../tenancy/tenant';
import { amount, add, roundValue, toDecimalString } from '../units/decimal';
import { call } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { NICKEL_QUOTES } from '../hedging/fixtures/quote-table';
import { COBALT_REF } from '../hedging/test-support';
import { bucketOf, lineValue, type Bucket } from './lines';
import type { ValuationRun } from './runs';
import {
  getRun,
  getRunLines,
  listRuns,
  processRun,
  RunInputError,
  startRun,
  STALE_AFTER_MS,
} from './runs.server';
import { appOn, RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';

/** Σ kg of the lines of a metal, side and bucket of a run. */
async function kg(
  tenant: Tenant,
  runId: string,
  metal: string,
  side: 'buy' | 'sell',
  bucket: Bucket
): Promise<string> {
  const lines = (await getRunLines(tenant, runId)).filter(
    (l) =>
      l.metal === metal && l.side === side && l.lineKind === 'physical' && bucketOf(l) === bucket
  );
  return toDecimalString(
    lines.reduce((sum, l) => add(sum, amount(l.quantityKg)), amount('0')),
    5
  );
}

describe('valuation runs', () => {
  let db: TestDb;
  let s: WorkbookScenario;

  beforeEach(async () => {
    db = await createTestDb();
    s = await workbookScenario(db);
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 a run can be started for today, a past date and a future date', async () => {
    for (const runDate of ['2026-12-08', RUN_DATE, '2030-06-30']) {
      const run = await startRun(s.tenant, { runDate }, { today: '2026-12-08' });
      expect(run).toMatchObject({ runDate, status: 'queued', progressDone: 0 });
    }
    await expect(startRun(s.tenant, { runDate: '2019-02-30' })).rejects.toThrow();
    await expect(startRun(s.tenant, { runDate: '' })).rejects.toThrow();
  });

  it('AC1 the run is asynchronous: the API answers queued at once and the background task finishes it with progress', async () => {
    const a = await appOn(db);
    const post = await call(a.app, a.env, 'POST', '/api/valuation-runs', {
      cookie: a.cookie,
      body: { runDate: RUN_DATE },
    });
    expect(post.status).toBe(202);
    const { run } = (await post.json()) as { run: ValuationRun };
    expect(run).toMatchObject({ status: 'queued', progressDone: 0, progressTotal: 0 });
    expect(a.queued).toHaveLength(1);

    const poll = async () =>
      (
        (await (
          await call(a.app, a.env, 'GET', `/api/valuation-runs/${run.id}`, { cookie: a.cookie })
        ).json()) as { run: ValuationRun }
      ).run;
    expect((await poll()).status).toBe('queued');

    await a.flush();
    const done = await poll();
    expect(done.status).toBe('done');
    expect(done.progressTotal).toBeGreaterThan(0);
    expect(done.progressDone).toBe(done.progressTotal);
    expect(done.finishedAt).not.toBeNull();
  });

  it('AC1 progress is saved step by step while the run is running', async () => {
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    const seen: Array<{ status: string; done: number; total: number }> = [];
    const finished = await processRun(s.tenant, run.id, {
      chunkSize: 25,
      onProgress: async ({ done, total }) => {
        const now = await getRun(s.tenant, run.id);
        seen.push({ status: now?.status ?? '', done: now?.progressDone ?? -1, total });
        expect(now?.progressDone).toBe(done);
      },
    });
    expect(finished.status).toBe('done');
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.every((p, i) => i === 0 || p.done >= (seen[i - 1]?.done ?? 0))).toBe(true);
    expect(seen.slice(0, -1).every((p) => p.status === 'running')).toBe(true);
    expect(seen.some((p) => p.done > 0 && p.done < p.total)).toBe(true);
    expect(seen.at(-1)?.done).toBe(seen.at(-1)?.total);
  });

  it('AC1 a run left queued is picked up by the poll, a finished or running run is left alone', async () => {
    const a = await appOn(db);
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    const poke = async () =>
      (
        (await (
          await call(a.app, a.env, 'POST', `/api/valuation-runs/${run.id}/process`, {
            cookie: a.cookie,
          })
        ).json()) as { run: ValuationRun }
      ).run;
    expect((await poke()).status).toBe('done');
    const lines = await getRunLines(s.tenant, run.id);
    expect((await poke()).status).toBe('done');
    expect(await getRunLines(s.tenant, run.id)).toEqual(lines);

    // another worker holds a running run: it is not taken twice
    const busy = await startRun(s.tenant, { runDate: RUN_DATE });
    const fresh = new Date('2026-12-08T10:00:00.000Z');
    await db.execute(
      "UPDATE valuation_runs SET status = 'running', heartbeat_at = $2 WHERE id = $1",
      [busy.id, fresh.toISOString()]
    );
    expect(
      (await processRun(s.tenant, busy.id, { now: () => new Date(fresh.getTime() + 1000) })).status
    ).toBe('running');
    // ...until its heartbeat is stale
    const taken = await processRun(s.tenant, busy.id, {
      now: () => new Date(fresh.getTime() + STALE_AFTER_MS + 1000),
    });
    expect(taken.status).toBe('done');
    expect((await poke()).id).toBe(run.id);
    expect(
      (
        await call(a.app, a.env, 'POST', '/api/valuation-runs/vr_nope/process', {
          cookie: a.cookie,
        })
      ).status
    ).toBe(404);
  });

  it('AC1 a run that cannot be valued fails with its reason and keeps no lines', async () => {
    await db.execute('DELETE FROM prices WHERE metal_reference_id = $1', [COBALT_REF]);
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    const failed = await processRun(s.tenant, run.id);
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain(COBALT_REF);
    expect(failed.finishedAt).not.toBeNull();
    expect(await getRunLines(s.tenant, run.id)).toEqual([]);
  });

  it('AC1 the API refuses a bad date, a foreign contract, an unknown company and an unsupported valuation method', async () => {
    const a = await appOn(db);
    const post = (body: unknown) =>
      call(a.app, a.env, 'POST', '/api/valuation-runs', { cookie: a.cookie, body });
    const bad = await post({ runDate: 'tomorrow' });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'runDate'
    );
    const contract = await post({ runDate: RUN_DATE, scope: { contractId: 'con_nope' } });
    expect(contract.status).toBe(400);
    expect(((await contract.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'scope.contractId'
    );
    expect((await post({ runDate: RUN_DATE, scope: { companyId: 'co_nope' } })).status).toBe(400);
    expect(
      (
        await post({
          runDate: RUN_DATE,
          scope: { periodFrom: '2019-02-01', periodTo: '2019-01-01' },
        })
      ).status
    ).toBe(400);
    await db.execute(
      "UPDATE companies SET stock_valuation_method = 'FIFO' WHERE id = 'co_hedgile_limited'"
    );
    const fifo = await post({ runDate: RUN_DATE });
    expect(fifo.status).toBe(400);
    expect(
      ((await fifo.json()) as { issues: Record<string, string> }).issues['scope.companyId']
    ).toContain('FIFO');
    await expect(startRun(s.tenant, { runDate: RUN_DATE })).rejects.toBeInstanceOf(RunInputError);
    expect(await listRuns(s.tenant)).toEqual([]);
    expect(a.queued).toHaveLength(0);
  });

  it('AC2 only lines posted on or before the run date count', async () => {
    // The final analysis is posted 02/05/2019: a run on 01/05/2019 still values the contract-creation quantities.
    const before = await startRun(s.tenant, { runDate: '2019-05-01' });
    const after = await startRun(s.tenant, { runDate: RUN_DATE });
    await processRun(s.tenant, before.id);
    await processRun(s.tenant, after.id);
    expect(await kg(s.tenant, before.id, 'Nickel', 'buy', 'delivered_fixed')).toBe('355000.00000');
    expect(await kg(s.tenant, before.id, 'Nickel', 'sell', 'delivered_fixed')).toBe('142000.00000');
    expect(await kg(s.tenant, after.id, 'Nickel', 'buy', 'delivered_fixed')).toBe('362257.49000');
    expect(await kg(s.tenant, after.id, 'Nickel', 'sell', 'delivered_fixed')).toBe('144903.00000');
  });

  it('AC2 nothing posted after the run date counts: not a contract nor a quote', async () => {
    const none = await startRun(s.tenant, { runDate: '2018-11-17' });
    await processRun(s.tenant, none.id);
    expect(await getRunLines(s.tenant, none.id)).toEqual([]);

    // a quote posted after the run date is not published yet on it: its quote day is not fixed
    await db.execute(
      "UPDATE prices SET posting_date = '2019-06-01' WHERE metal_reference_id = 'ref_lme_ni_cash' AND price_date = '2019-01-15'"
    );
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    await processRun(s.tenant, run.id);
    expect(
      Number(await kg(s.tenant, run.id, 'Nickel', 'buy', 'delivered_not_fixed'))
    ).toBeGreaterThan(16000);
    expect(await kg(s.tenant, run.id, 'Nickel', 'buy', 'delivered_fixed')).not.toBe('362257.49000');
  });

  it('AC2 a line is delivered on its delivery date and fixed from its quote day on: the future is left unfixed', async () => {
    const early = await startRun(s.tenant, { runDate: '2018-12-12' });
    const late = await startRun(s.tenant, { runDate: '2019-01-15' });
    await processRun(s.tenant, early.id);
    await processRun(s.tenant, late.id);
    const earlyLines = await getRunLines(s.tenant, early.id);
    expect(earlyLines.length).toBeGreaterThan(0);
    expect(earlyLines.every((l) => !l.delivered)).toBe(true); // delivery 13/12/2018
    expect(earlyLines.every((l) => !l.fixed)).toBe(true); // QPs are in 2019
    const lateLines = await getRunLines(s.tenant, late.id);
    const nickel = lateLines.filter((l) => l.metal === 'Nickel' && !l.isReversal);
    expect(nickel.every((l) => l.delivered)).toBe(true);
    expect(nickel.filter((l) => l.fixed).every((l) => l.quoteDay <= '2019-01-15')).toBe(true);
    expect(nickel.filter((l) => !l.fixed).every((l) => l.quoteDay > '2019-01-15')).toBe(true);
    // not fixed lines are valued at the closing rate of the run date, fixed ones at their own quote
    expect(nickel.filter((l) => !l.fixed).every((l) => l.price === l.closingPrice)).toBe(true);
    const lastKnown = NICKEL_QUOTES.filter(([d]) => d <= '2019-01-15').at(-1)?.[1];
    expect(new Set(nickel.map((l) => Number(l.closingPrice)))).toEqual(
      new Set([Number(lastKnown)])
    );
  });

  it('AC3 each run is saved as a simulation with its date, scope and who started it', async () => {
    const first = await startRun(s.tenant, { runDate: RUN_DATE, scope: { metals: ['Nickel'] } });
    const second = await startRun(s.tenant, {
      runDate: '2019-01-15',
      scope: { periodFrom: '2019-01-01', periodTo: '2019-01-31', includeKnown: true },
    });
    await processRun(s.tenant, first.id);
    const runs = await listRuns(s.tenant);
    expect(runs.map((r) => r.number)).toEqual(['VR000002', 'VR000001']);
    expect(runs[1]).toMatchObject({
      id: first.id,
      runDate: RUN_DATE,
      scope: { metals: ['Nickel'] },
      status: 'done',
      startedBy: 'u_hedge',
      companyId: 'co_hedgile_limited',
      valuationMethod: 'WAVG',
    });
    expect(runs[1]?.startedByName).toBe('hedge@x.test');
    expect(runs[0]).toMatchObject({
      id: second.id,
      scope: { periodFrom: '2019-01-01', periodTo: '2019-01-31', includeKnown: true },
      status: 'queued',
    });
    // the scope limits the lines: nickel only
    expect(new Set((await getRunLines(s.tenant, first.id)).map((l) => l.metal))).toEqual(
      new Set(['Nickel'])
    );
    // the audit trail has who started and completed it
    const audit = await db.query<{ action: string; user_id: string }>(
      "SELECT action, user_id FROM audit_log WHERE object_type = 'valuation_run' AND object_id = $1 ORDER BY created_at, id",
      [first.id]
    );
    expect(audit.map((a) => a.action).sort()).toEqual([
      'valuation_run.completed',
      'valuation_run.started',
    ]);
    expect(audit.every((a) => a.user_id === 'u_hedge')).toBe(true);
  });

  it('AC3 a simulation stays as it was when the contracts change afterwards', async () => {
    const run = await startRun(s.tenant, { runDate: RUN_DATE });
    await processRun(s.tenant, run.id);
    const before = await getRunLines(s.tenant, run.id);
    expect(before.length).toBeGreaterThan(0);
    await db.execute("DELETE FROM contracts WHERE organisation_id = 'org_hedgile'");
    expect(await getRunLines(s.tenant, run.id)).toEqual(before);
  });

  it('AC3 KNOWN lines keep their frozen price unless the scope re-prices them', async () => {
    await db.execute(
      "UPDATE prices SET value = 20 WHERE metal_reference_id = 'ref_lme_ni_cash' AND price_date = '2019-01-15'"
    );
    const frozen = await startRun(s.tenant, { runDate: RUN_DATE });
    const repriced = await startRun(s.tenant, { runDate: RUN_DATE, scope: { includeKnown: true } });
    await processRun(s.tenant, frozen.id);
    await processRun(s.tenant, repriced.id);
    const value = async (id: string) =>
      toDecimalString(
        roundValue(
          (await getRunLines(s.tenant, id))
            .filter(
              (l) => l.metal === 'Nickel' && l.side === 'buy' && bucketOf(l) === 'delivered_fixed'
            )
            .reduce((sum, l) => add(sum, lineValue(l)), amount('0'))
        ),
        2
      );
    expect(await value(frozen.id)).toBe('4149494.89');
    expect(Number(await value(repriced.id))).toBeGreaterThan(4149494.89 + 100000);
  });
});
