import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { createApp } from '../server/app';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { decodeNotices, NOTICES_HEADER } from './notices';

/**
 * Steps that never fail a save (hedging lines, value snapshots) used to report only to the Worker log.
 * Now the person who saved gets what was not finished and why, in the answer itself.
 */
const contract = (quality: Array<{ element: string; percentage: string; basis: string }>) => ({
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  postingDate: '2018-11-18',
  items: [
    {
      materialId: 'mat_m0001',
      quantity: '1000000',
      unit: 'kg',
      quality,
      pricing: [
        { metalReferenceId: NICKEL_REF, payablePct: '70', qpRule: 'month_average', qpOffset: 1 },
        {
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'fixed_month',
          qpMonth: '2018-12',
        },
      ],
    },
  ],
});
const fullQuality = [
  { element: 'H2O', percentage: '46', basis: 'NWW' },
  { element: 'Ni', percentage: '40', basis: 'NDW' },
  { element: 'Co', percentage: '4', basis: 'NDW' },
];

/** A database that starts refusing, as Cloudflare does past the subrequest limit. */
function limitedDb(db: Db, allowed: number): Db {
  let calls = 0;
  const gate = () => {
    calls++;
    if (calls > allowed) {
      throw new Error(
        'Error connecting to database: Error: Too many subrequests by single Worker invocation.'
      );
    }
  };
  return {
    query: async (t, p) => (gate(), db.query(t, p)),
    first: async (t, p) => (gate(), db.first(t, p)),
    execute: async (t, p) => (gate(), db.execute(t, p)),
    batch: async (s) => (gate(), db.batch(s)),
  };
}

describe('what a save could not finish comes back to the person', () => {
  let db: TestDb;
  const env = createTestEnv();
  let cookie: string;

  beforeEach(async () => {
    db = await createTestDb();
    await hedgileWithQuoteTable(db);
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
  });
  afterEach(async () => {
    await db.close();
  });

  const save = (database: Db, body: unknown) =>
    call(createApp({ db: () => database }), env, 'POST', '/api/contracts', { cookie, body });

  it('a complete save carries no notices', async () => {
    const res = await save(db, contract(fullQuality));
    expect(res.status).toBe(201);
    expect(res.headers.get(NOTICES_HEADER)).toBeNull();
  });

  it('a pricing line that cannot be built is named with its cause', async () => {
    const res = await save(db, contract(fullQuality.filter((q) => q.element !== 'Co')));
    expect(res.status).toBe(201);
    expect(decodeNotices(res.headers.get(NOTICES_HEADER))).toContainEqual({
      level: 'warning',
      title: 'Cobalt final pricing line not built',
      cause: 'The item has no Co in its quality',
    });
  });

  it('the Worker subrequest limit is named in plain words, with the technical message kept', async () => {
    // Enough for sign-in and the contract itself, not for the hedging step after it.
    const res = await save(limitedDb(db, 14), contract(fullQuality));
    expect(res.status).toBe(201);
    const notices = decodeNotices(res.headers.get(NOTICES_HEADER));
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      expect(n.cause).toMatch(/more database calls in this one action than Cloudflare allows/);
      expect(n.technical).toMatch(/Too many subrequests/);
    }
  });

  it('a request that fails on the limit answers 500 with the cause, not only "internal"', async () => {
    const res = await save(limitedDb(db, 4), contract(fullQuality));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe('internal');
    expect(body.message).toMatch(/more database calls in this one action than Cloudflare allows/);
  });
});
