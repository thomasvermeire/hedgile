import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

describe('/api/currencies', () => {
  let t: Setup;
  let admin: string;
  let member: string;

  beforeEach(async () => {
    t = await testApp();
    const db = t.db as TestDb;
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u2',
      email: 'b@x.test',
      role: 'user',
    });
    await runSqlFile(db, 'db/reset-demo.sql');
    admin = await signedInCookie(t.env, 'u1', 'org_hedgile');
    member = await signedInCookie(t.env, 'u2', 'org_hedgile');
  });

  const put = (cookie: string, companyId: string, reportingCurrency: string) =>
    call(t.app, t.env, 'PUT', `/api/currencies/companies/${companyId}/reporting-currency`, {
      cookie,
      body: { reportingCurrency },
    });

  it('lists the base currency and the entities', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/currencies', { cookie: member });
    expect(await res.json()).toMatchObject({
      baseCurrency: 'USD',
      canEdit: false,
      entities: [{ id: 'co_hedgile_limited', reportingCurrency: null }],
    });
  });

  it('lets an admin set the reporting currency, and back to the base currency', async () => {
    expect((await put(admin, 'co_hedgile_limited', 'eur')).status).toBe(200);
    const after = await call(t.app, t.env, 'GET', '/api/currencies', { cookie: admin });
    expect(await after.json()).toMatchObject({ entities: [{ reportingCurrency: 'EUR' }] });
    await put(admin, 'co_hedgile_limited', 'USD');
    const back = await call(t.app, t.env, 'GET', '/api/currencies', { cookie: admin });
    expect(await back.json()).toMatchObject({ entities: [{ reportingCurrency: null }] });
  });

  it('refuses members (403), bad codes (400) and unknown companies (404)', async () => {
    expect((await put(member, 'co_hedgile_limited', 'EUR')).status).toBe(403);
    const bad = await put(admin, 'co_hedgile_limited', 'XYZ');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: 'invalid',
      issues: { reportingCurrency: 'Choose a currency from the list' },
    });
    expect((await put(admin, 'co_nope', 'EUR')).status).toBe(404);
  });
});
