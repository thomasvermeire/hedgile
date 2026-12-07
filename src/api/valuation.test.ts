import { describe, expect, it } from 'vitest';
import { runSqlFile } from '../test/db';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

describe('/api/valuation', () => {
  it('is 401 without a session', async () => {
    const { app, env } = await testApp();
    expect((await call(app, env, 'GET', '/api/valuation')).status).toBe(401);
  });

  it('lists Hedgile Limited with WAVG, and nothing for another organisation', async () => {
    const { app, env, db } = await testApp();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    await seedOrgWithUser(db, {
      orgId: 'org_other',
      orgName: 'Other',
      userId: 'u2',
      email: 'o@x.test',
    });
    await runSqlFile(db, 'db/reset-demo.sql');
    const get = async (userId: string, org: string) => {
      const res = await call(app, env, 'GET', '/api/valuation', {
        cookie: await signedInCookie(env, userId, org),
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as { valuations: { name: string; method: string | null }[] })
        .valuations;
    };
    expect(await get('u1', 'org_hedgile')).toContainEqual(
      expect.objectContaining({ name: 'Hedgile Limited', method: 'WAVG' })
    );
    expect(await get('u2', 'org_other')).toEqual([]);
  });
});
