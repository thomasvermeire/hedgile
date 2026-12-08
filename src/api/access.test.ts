import { beforeEach, describe, expect, it } from 'vitest';
import type { AccessView } from '../access/access';
import { settingsSections } from '../settings/sections';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

describe('/api/access (Settings > Access)', () => {
  let t: TestApp;
  let adminCookie: string;
  let memberCookie: string;
  let rivalCookie: string;

  beforeEach(async () => {
    t = await testApp({ now: () => new Date('2026-12-08T10:00:00.000Z') });
    // BOOTSTRAP_ADMIN_EMAIL in the test env is admin@hedgile.test
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_boot',
      email: 'admin@hedgile.test',
      role: 'admin',
    });
    await t.db.execute(
      "UPDATE memberships SET access_source = 'bootstrap' WHERE user_id = 'u_boot'"
    );
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_anna',
      email: 'anna@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_bob',
      email: 'bob@x.test',
      role: 'user',
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u_rival',
      email: 'rival@y.test',
      role: 'admin',
    });
    adminCookie = await signedInCookie(t.env, 'u_anna', 'org_hedgile');
    memberCookie = await signedInCookie(t.env, 'u_bob', 'org_hedgile');
    rivalCookie = await signedInCookie(t.env, 'u_rival', 'org_rival');
  });

  const get = (cookie?: string) =>
    call(t.app, t.env, 'GET', '/api/access', cookie ? { cookie } : {});

  it('AC1: a member cannot open the Access API (403), nor can a signed-out visitor (401)', async () => {
    const res = await get(memberCookie);
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain('anna@x.test');
    expect((await get()).status).toBe(401);
  });

  it('AC1: the Access entry is admin-only, so members do not see it in the Settings menu', () => {
    const access = settingsSections.find((s) => s.path === 'access');
    expect(access?.adminOnly).toBe(true);
    expect(settingsSections.filter((s) => s.adminOnly).map((s) => s.path)).toContain('access');
  });

  it('AC2: an admin sees only the people of their own organisation', async () => {
    const hedgile = (await (await get(adminCookie)).json()) as AccessView;
    expect(hedgile.people.map((p) => p.email)).toEqual([
      'admin@hedgile.test',
      'anna@x.test',
      'bob@x.test',
    ]);
    const rival = (await (await get(rivalCookie)).json()) as AccessView;
    expect(rival.people.map((p) => p.email)).toEqual(['rival@y.test']);
    expect(rival.pending).toEqual([]);
  });

  it('AC3: each row shows how access was granted, role and last seen', async () => {
    await t.db.execute(
      "UPDATE users SET last_sign_in_at = '2026-12-01T09:00:00.000Z' WHERE id = 'u_bob'"
    );
    await t.db.execute(
      "UPDATE users SET last_seen_at = '2026-12-07T08:30:00.000Z' WHERE id = 'u_boot'"
    );
    const view = (await (await get(adminCookie)).json()) as AccessView;
    const by = Object.fromEntries(view.people.map((p) => [p.email, p]));
    expect(by['admin@hedgile.test']).toMatchObject({
      source: 'configured',
      role: 'admin',
      lastSeenAt: '2026-12-07T08:30:00.000Z',
    });
    expect(by['anna@x.test']).toMatchObject({ source: 'invitation', role: 'admin' });
    // Anna's own request just now is her last seen (recorded by requireTenant)
    expect(by['anna@x.test']?.lastSeenAt).toBe('2026-12-08T10:00:00.000Z');
    expect(by['bob@x.test']).toMatchObject({
      source: 'invitation',
      role: 'user',
      lastSeenAt: '2026-12-01T09:00:00.000Z',
    });
    expect(view.configuration.configuredAdminEmail).toBe('admin@hedgile.test');
  });

  it('AC4: named members who have not signed in yet are listed separately', async () => {
    const invite = await call(t.app, t.env, 'POST', '/api/settings/members', {
      cookie: adminCookie,
      body: { email: 'carol@x.test', role: 'user' },
    });
    expect(invite.status).toBe(201);
    const view = (await (await get(adminCookie)).json()) as AccessView;
    expect(view.pending).toMatchObject([
      { email: 'carol@x.test', role: 'user', source: 'invitation' },
    ]);
    expect(view.people.map((p) => p.email)).not.toContain('carol@x.test');
  });
});
