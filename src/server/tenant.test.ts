import { beforeAll, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context.js';

describe('requireTenant', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
    await seedOrgWithUser(t.db, {
      orgId: 'org_a',
      orgName: 'A',
      userId: 'usr_a',
      email: 'a@a.test',
      role: 'admin',
    });
  });

  it('refuses a request without a session with 401', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/session');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthenticated' });
  });

  it('refuses a forged session cookie', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/session', {
      cookie: 'hedgile_session=forged.value',
    });
    expect(res.status).toBe(401);
  });

  it('lets a member in', async () => {
    const cookie = await signedInCookie(t.env, 'usr_a', 'org_a');
    const res = await call(t.app, t.env, 'GET', '/api/session', { cookie });
    expect(res.status).toBe(200);
  });

  it('signs out a user whose membership was removed', async () => {
    await seedOrgWithUser(t.db, {
      orgId: 'org_a',
      orgName: 'A',
      userId: 'usr_gone',
      email: 'gone@a.test',
    });
    const cookie = await signedInCookie(t.env, 'usr_gone', 'org_a');
    expect((await call(t.app, t.env, 'GET', '/api/session', { cookie })).status).toBe(200);
    await t.db.execute('DELETE FROM memberships WHERE user_id = $1', ['usr_gone']);
    const res = await call(t.app, t.env, 'GET', '/api/session', { cookie });
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toContain('hedgile_session=');
  });

  it('refuses a session for an organisation the user is not in', async () => {
    const cookie = await signedInCookie(t.env, 'usr_a', 'org_hedgile');
    expect((await call(t.app, t.env, 'GET', '/api/session', { cookie })).status).toBe(401);
  });

  it('signs out when the session version no longer matches', async () => {
    const cookie = await signedInCookie(t.env, 'usr_a', 'org_a', 0);
    await t.db.execute('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [
      'usr_a',
    ]);
    expect((await call(t.app, t.env, 'GET', '/api/session', { cookie })).status).toBe(401);
    const fresh = await signedInCookie(t.env, 'usr_a', 'org_a', 1);
    expect((await call(t.app, t.env, 'GET', '/api/session', { cookie: fresh })).status).toBe(200);
  });
});
