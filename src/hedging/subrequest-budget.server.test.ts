import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import {
  countingDb,
  SUBREQUEST_BUDGET as BUDGET,
  WORKER_SUBREQUEST_LIMIT,
} from '../test/subrequests';
import type { Tenant } from '../tenancy/tenant';
import { listMetalPricingLines } from './hedging.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

/**
 * Bug "Ni lines are still blank after saving changes": on Cloudflare every database call is a subrequest,
 * and the free Workers plan allows 50 per request. Saving PC000001 read one price per quote day (the Ni
 * final QP alone has 22), ran past the limit, and the Ni pricing lines (built after Co) were logged as
 * 'Too many subrequests' and left blank. These tests count every database call of the real requests.
 */
const holdingTitle = { qpEvent: 'holding_title_certificate' };
const body = {
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  expectedDeliveryMonth: '2018-12',
  postingDate: '2018-11-18',
  charges: [
    { code: 'SH', description: 'Shipping', amountPerWmt: '80', direction: 'deduct' },
    { code: 'TC', description: 'Treatment', amountPerWmt: '35', direction: 'deduct' },
  ],
  items: [
    {
      materialId: 'mat_m0001',
      quantity: '355000',
      unit: 'kg',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      quality: [
        { element: 'H2O', percentage: '46', basis: 'NWW' },
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'Co', percentage: '4', basis: 'NDW' },
      ],
      pricing: [
        {
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'month_average',
          qpOffset: 1,
          ...holdingTitle,
        },
        {
          kind: 'provisional',
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 0,
          ...holdingTitle,
        },
        {
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'fixed_month',
          qpMonth: '2018-12',
        },
        {
          kind: 'provisional',
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 0,
          ...holdingTitle,
        },
      ],
    },
  ],
};

describe('a contract save stays within the Worker subrequest limit', () => {
  let db: TestDb;
  let counted: ReturnType<typeof countingDb>;
  const env = createTestEnv();
  const app = () => createApp({ db: () => counted });
  let cookie: string;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    counted = countingDb(db);
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
  });
  afterEach(async () => {
    await db.close();
  });

  const send = async (method: string, path: string, json?: unknown) => {
    counted.calls = 0;
    const res = await call(app(), env, method, path, {
      cookie,
      ...(json === undefined ? {} : { body: json }),
    });
    return { res, calls: counted.calls };
  };

  const builtLines = async (contractId: string) =>
    (await listMetalPricingLines(tenant, { contractId }))
      .map((l) => `${l.metal}:${l.kind}:${l.quantityKg === null ? 'blank' : 'built'}`)
      .sort();

  it('creating, saving and opening PC000001 each stay under the budget, and every pricing line is built', async () => {
    const created = await send('POST', '/api/contracts', body);
    expect(created.res.status).toBe(201);
    const { id } = (await created.res.json()) as { id: string };
    expect(created.calls).toBeLessThanOrEqual(BUDGET);

    const saved = await send('PUT', `/api/contracts/${id}`, body);
    expect(saved.res.status).toBe(200);
    expect(saved.calls).toBeLessThanOrEqual(BUDGET);

    const opened = await send('GET', `/api/contracts/${id}/overview`);
    expect(opened.res.status).toBe(200);
    expect(opened.calls).toBeLessThan(WORKER_SUBREQUEST_LIMIT);

    expect(await builtLines(id)).toEqual([
      'Cobalt:final:built',
      'Cobalt:provisional:built',
      'Nickel:final:built',
      'Nickel:provisional:built',
    ]);
  });
});
