import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hedgileWithQuoteTable } from '../hedging/test-support';
import { COMPANY, makeLot } from '../strategic/test-support';
import type { EligibleLot } from '../strategic/strategic';
import { call, createTestEnv, signedInCookie, testApp, type TestApp } from '../test/context';
import type { TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';

describe('strategic inventory API', () => {
  let t: TestApp;
  let tenant: Tenant;
  let cookie: string;

  beforeEach(async () => {
    t = await testApp({ now: () => new Date('2026-12-08T10:00:00.000Z') });
    tenant = await hedgileWithQuoteTable(t.db as TestDb);
    cookie = await signedInCookie(createTestEnv(), 'u_hedge', 'org_hedgile');
  });
  afterEach(async () => {
    await (t.db as TestDb).close();
  });

  const get = (path: string) => call(t.app, t.env, 'GET', path, { cookie });

  it('AC1: the company and metal are picked in the query; a wrong one is a 400, signed out is a 401', async () => {
    const nov = await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    const dec = await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    const ok = await get(`/api/strategic-inventory/lots?companyId=${COMPANY}&metal=Nickel`);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { lots: EligibleLot[] };
    expect(body.lots.map((l) => l.lotId).sort()).toEqual([nov.lotId, dec.lotId].sort());

    expect((await get(`/api/strategic-inventory/lots?companyId=nope&metal=Nickel`)).status).toBe(
      400
    );
    expect((await get(`/api/strategic-inventory/lots?metal=Nickel`)).status).toBe(400);
    const anonymous = await call(
      t.app,
      t.env,
      'GET',
      `/api/strategic-inventory/lots?companyId=${COMPANY}&metal=Nickel`
    );
    expect(anonymous.status).toBe(401);
  });
});
