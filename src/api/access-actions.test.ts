import { beforeEach, describe, expect, it } from 'vitest';
import type { AccessView } from '../access/access';
import { signInWithLaimonId } from '../tenancy/sign-in.server';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

const ISSUER = 'https://id.laimon.test';

describe('Settings > Access actions: promote, demote, disable, enable', () => {
  let t: TestApp;
  let anna: string;
  let bob: string;
  let boot: string;
  let r1: string;

  beforeEach(async () => {
    t = await testApp({ now: () => new Date('2026-12-08T10:00:00.000Z') });
    // admin@hedgile.test is BOOTSTRAP_ADMIN_EMAIL in the test env
    const people = [
      ['org_hedgile', 'Hedgile', 'u_boot', 'admin@hedgile.test', 'admin'],
      ['org_hedgile', 'Hedgile', 'u_anna', 'anna@x.test', 'admin'],
      ['org_hedgile', 'Hedgile', 'u_bob', 'bob@x.test', 'user'],
      ['org_rival', 'Rival', 'u_r1', 'r1@y.test', 'admin'],
    ] as const;
    for (const [orgId, orgName, userId, email, role] of people) {
      await seedOrgWithUser(t.db, { orgId, orgName, userId, email, role });
    }
    anna = await signedInCookie(t.env, 'u_anna', 'org_hedgile');
    bob = await signedInCookie(t.env, 'u_bob', 'org_hedgile');
    boot = await signedInCookie(t.env, 'u_boot', 'org_hedgile');
    r1 = await signedInCookie(t.env, 'u_r1', 'org_rival');
  });

  const send = (cookie: string, method: string, path: string, body?: unknown) =>
    call(t.app, t.env, method, `/api/access${path}`, { cookie, ...(body ? { body } : {}) });
  const view = async (cookie: string) =>
    (await (await send(cookie, 'GET', '')).json()) as AccessView;
  const membershipOf = (userId: string) => `mem_${userId}`;
  const message = async (res: Response) =>
    Object.values(((await res.json()) as { issues: Record<string, string> }).issues)[0];
  const signIn = (subject: string, email: string, day: string) =>
    signInWithLaimonId(
      t.db,
      { issuer: ISSUER, subject, email, emailVerified: true, name: subject },
      { bootstrapAdminEmail: 'admin@hedgile.test', now: new Date(`2026-12-${day}T10:00:00.000Z`) }
    );
  const session = (cookie: string) => call(t.app, t.env, 'GET', '/api/session', { cookie });

  it('AC1: a promotion or demotion takes effect on the next request and survives a new LaimonID sign-in', async () => {
    expect((await send(bob, 'GET', '')).status).toBe(403);
    const promote = await send(anna, 'PATCH', `/${membershipOf('u_bob')}/role`, { role: 'admin' });
    expect(promote.status).toBe(200);
    expect((await send(bob, 'GET', '')).status).toBe(200); // same cookie, next request
    expect((await signIn('u_bob', 'bob@x.test', '09')).ok).toBe(true);
    expect((await view(anna)).people.find((p) => p.email === 'bob@x.test')?.role).toBe('admin');
    const demote = await send(anna, 'PATCH', `/${membershipOf('u_bob')}/role`, { role: 'user' });
    expect(demote.status).toBe(200);
    expect((await send(bob, 'GET', '')).status).toBe(403);
    expect((await signIn('u_bob', 'bob@x.test', '10')).ok).toBe(true);
    expect((await view(anna)).people.find((p) => p.email === 'bob@x.test')?.role).toBe('user');
  });

  it("AC2: a configured admin shows 'set in configuration' and cannot be changed (server refuses)", async () => {
    const people = (await view(anna)).people;
    expect(people.find((p) => p.email === 'admin@hedgile.test')).toMatchObject({
      configured: true,
      source: 'configured',
    });
    expect(people.find((p) => p.email === 'anna@x.test')?.configured).toBe(false);
    const demote = await send(anna, 'PATCH', `/${membershipOf('u_boot')}/role`, { role: 'user' });
    expect(demote.status).toBe(400);
    expect(await message(demote)).toMatch(/set in configuration/);
    const disable = await send(anna, 'POST', `/${membershipOf('u_boot')}/disable`);
    expect(disable.status).toBe(400);
    expect(await message(disable)).toMatch(/set in configuration/);
    const remove = await call(
      t.app,
      t.env,
      'DELETE',
      `/api/settings/members/${membershipOf('u_boot')}`,
      { cookie: anna }
    );
    expect(remove.status).toBe(400);
    expect((await send(boot, 'GET', '')).status).toBe(200);
  });

  it('AC3: the last admin cannot be demoted and nobody can disable themselves', async () => {
    const demote = await send(r1, 'PATCH', `/${membershipOf('u_r1')}/role`, { role: 'user' });
    expect(demote.status).toBe(400);
    expect(await message(demote)).toMatch(/at least one admin/);
    const self = await send(r1, 'POST', `/${membershipOf('u_r1')}/disable`);
    expect(self.status).toBe(400);
    expect(await message(self)).toMatch(/yourself/);
    expect((await send(anna, 'POST', `/${membershipOf('u_anna')}/disable`)).status).toBe(400);
    expect((await send(r1, 'GET', '')).status).toBe(200);
  });

  it('AC3: a disabled admin no longer counts, so the last enabled admin stays protected', async () => {
    await seedOrgWithUser(t.db, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u_r2',
      email: 'r2@y.test',
      role: 'admin',
    });
    expect((await send(r1, 'POST', `/${membershipOf('u_r2')}/disable`)).status).toBe(200);
    const demote = { role: 'user' };
    expect((await send(r1, 'PATCH', `/${membershipOf('u_r1')}/role`, demote)).status).toBe(400);
    expect((await send(r1, 'POST', `/${membershipOf('u_r2')}/enable`)).status).toBe(200);
    expect((await send(r1, 'PATCH', `/${membershipOf('u_r1')}/role`, demote)).status).toBe(200);
  });

  it('AC4: a disabled person is refused on the next request (the check every route and the Claude connector share) and their records remain', async () => {
    expect((await session(bob)).status).toBe(200);
    expect((await send(anna, 'POST', `/${membershipOf('u_bob')}/disable`)).status).toBe(200);
    const refused = await session(bob);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: 'disabled' });
    expect((await call(t.app, t.env, 'GET', '/api/contracts', { cookie: bob })).status).toBe(401);
    // records remain
    expect(await t.db.first("SELECT 1 FROM users WHERE id = 'u_bob'")).not.toBeNull();
    expect(await t.db.first("SELECT 1 FROM memberships WHERE user_id = 'u_bob'")).not.toBeNull();
    expect((await view(anna)).people.find((p) => p.email === 'bob@x.test')?.disabled).toBe(true);
    const audit = await t.db.first<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_id = 'u_bob' ORDER BY seq DESC LIMIT 1"
    );
    expect(audit?.action).toBe('user.disabled');
    // no new LaimonID sign-in either
    expect(await signIn('u_bob', 'bob@x.test', '09')).toEqual({ ok: false, reason: 'disabled' });
    // enabling brings them back
    expect((await send(anna, 'POST', `/${membershipOf('u_bob')}/enable`)).status).toBe(200);
    expect((await session(bob)).status).toBe(200);
  });

  it('AC4: someone in several organisations can only be disabled by an admin of all of them', async () => {
    await t.db.execute(
      "INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ('mem_bob_rival', 'org_rival', 'u_bob', 'bob@x.test', 'user')"
    );
    const res = await send(anna, 'POST', `/${membershipOf('u_bob')}/disable`);
    expect(res.status).toBe(400);
    expect(await message(res)).toMatch(/other organisations/);
    expect((await session(bob)).status).toBe(200);
  });

  it('AC4: members cannot use the actions, and another organisation or unknown membership is 404', async () => {
    expect((await send(bob, 'POST', `/${membershipOf('u_anna')}/disable`)).status).toBe(403);
    const promote = { role: 'admin' };
    expect((await send(bob, 'PATCH', `/${membershipOf('u_bob')}/role`, promote)).status).toBe(403);
    expect((await send(anna, 'POST', '/mem_nobody/disable')).status).toBe(404);
    expect((await send(anna, 'POST', `/${membershipOf('u_r1')}/disable`)).status).toBe(404);
  });
});
