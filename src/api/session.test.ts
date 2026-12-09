import { describe, expect, it } from 'vitest';
import type { HomeSummary } from '../home/home';
import type { SessionInfo } from '../navigation/session';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

describe('GET /api/session', () => {
  it('answers 401 without a session', async () => {
    const { app, env } = await testApp();
    const res = await call(app, env, 'GET', '/api/session');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthenticated' });
  });

  it('returns the user, organisation, menu and version', async () => {
    const { app, env, db } = await testApp();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'ann@x.test',
      role: 'admin',
    });
    const cookie = await signedInCookie(env, 'u1', 'org_hedgile');
    const res = await call(app, env, 'GET', '/api/session', { cookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SessionInfo;
    expect(body.user).toMatchObject({ id: 'u1', email: 'ann@x.test' });
    expect(body.organisation).toEqual({ id: 'org_hedgile', name: 'Hedgile' });
    expect(body.role).toBe('admin');
    expect(body.testMode).toBe(false);
    expect(typeof body.version.version).toBe('string');
    expect(body.menu.map((m) => m.id)).toContain('settings');
    const metals = body.menu
      .find((m) => m.id === 'market-data')
      ?.children?.find((m) => m.id === 'market-data/metals');
    expect(metals?.children?.length).toBeGreaterThan(0);
  });

  it('returns the home summary', async () => {
    const { app, env, db } = await testApp();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    const cookie = await signedInCookie(env, 'u1', 'org_hedgile');
    const res = await call(app, env, 'GET', '/api/session/home', { cookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as HomeSummary;
    expect(Object.keys(body).sort()).toEqual(
      ['activity', 'contracts', 'counts', 'hedging', 'prices', 'setup', 'waiting'].sort()
    );
    expect(body.setup).toHaveLength(6);
    expect(body.counts.companies).toBeGreaterThanOrEqual(1);
    // A member is not allowed to read Recent changes, so Home carries none.
    expect(body.activity).toBeNull();
  });

  it('answers 401 for the home summary without a session', async () => {
    const { app, env } = await testApp();
    expect((await call(app, env, 'GET', '/api/session/home')).status).toBe(401);
  });
});
