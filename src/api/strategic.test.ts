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

  const post = (path: string, body: unknown) => call(t.app, t.env, 'POST', path, { cookie, body });

  it('AC1: the preview endpoint gives totals and the auditor notice', async () => {
    const a = await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    const res = await post('/api/strategic-inventory/preview', {
      companyId: COMPANY,
      metal: 'Nickel',
      lotIds: [a.lotId],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      totalKg: '64800.00000',
      requiresAuditorApproval: true,
      auditorNotice: expect.stringContaining('auditor must approve'),
    });
    const bad = await post('/api/strategic-inventory/preview', {
      companyId: COMPANY,
      metal: 'Nickel',
      lotIds: ['nope'],
    });
    expect(bad.status).toBe(400);
  });

  it('AC2: booking without acknowledging the auditor notice is a 400', async () => {
    const a = await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    const body = { companyId: COMPANY, metal: 'Nickel', lotIds: [a.lotId] };
    expect((await post('/api/strategic-inventory/builds', body)).status).toBe(400);
    expect(
      (await post('/api/strategic-inventory/builds', { ...body, auditorNoticeAcknowledged: false }))
        .status
    ).toBe(400);
    expect(
      ((await (await get('/api/strategic-inventory/builds')).json()) as { builds: unknown[] })
        .builds
    ).toEqual([]);
  });

  it('AC3: confirming books the build-up (posting date defaults to today, a future date is refused)', async () => {
    const a = await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    const body = {
      companyId: COMPANY,
      metal: 'Nickel',
      lotIds: [a.lotId],
      auditorNoticeAcknowledged: true,
      memo: 'Because.',
    };
    const future = await post('/api/strategic-inventory/builds', {
      ...body,
      postingDate: '2999-01-01',
    });
    expect(future.status).toBe(400);
    const res = await post('/api/strategic-inventory/builds', body);
    expect(res.status).toBe(201);
    const { id, build } = (await res.json()) as {
      id: string;
      build: { number: string; postingDate: string; memo: string; totalKg: string };
    };
    expect(build).toMatchObject({ number: 'SB000001', memo: 'Because.', totalKg: '64800.00000' });
    expect(build.postingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const read = await get(`/api/strategic-inventory/builds/${id}`);
    expect(read.status).toBe(200);
    expect((await get('/api/strategic-inventory/builds/sb_nope')).status).toBe(404);
  });
});
