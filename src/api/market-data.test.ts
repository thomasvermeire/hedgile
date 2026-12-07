import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

describe('/api/market-data', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;

  beforeEach(async () => {
    ctx = await testApp();
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_b',
      orgName: 'B',
      userId: 'u2',
      email: 'b@x.test',
    });
  });

  it('is 401 without a session', async () => {
    expect(
      (await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash')).status
    ).toBe(401);
  });

  it('returns a reference of the own organisation, 404 for an unknown one or another organisation', async () => {
    const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
    const res = await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash', {
      cookie,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reference: {
        id: 'ref_lme_ni_cash',
        metal: 'Nickel',
        name: 'LME Nickel Cash Settlement',
        source: 'LME',
      },
    });
    expect(
      (await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/nope', { cookie })).status
    ).toBe(404);
    const other = await signedInCookie(ctx.env, 'u2', 'org_b');
    expect(
      (
        await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash', {
          cookie: other,
        })
      ).status
    ).toBe(404);
  });
});
