import { beforeEach, describe, expect, it } from 'vitest';
import { resetLaimonIdCache } from '../auth/laimon-id';
import type { MailMessage, Mailer } from '../mail/mailer';
import { createLoggingMailer } from '../mail/mailer';
import { createApp } from '../server/app';
import { createTestDb, type TestDb } from '../test/db';
import { call, createTestEnv, seedOrgWithUser, signedInCookie } from '../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import type { AccessView } from './access';
import { describeChange } from './changes';

const now = new Date('2026-12-08T10:00:00.000Z');

describe('Settings > Access: invitations', () => {
  let db: TestDb;
  let env: Env;
  let provider: FakeLaimonId;
  let sent: MailMessage[];
  let app: ReturnType<typeof createApp>;
  let adminCookie: string;
  let memberCookie: string;

  beforeEach(async () => {
    resetLaimonIdCache();
    db = await createTestDb();
    provider = await createFakeLaimonId({ now: () => now });
    env = createTestEnv({
      ...provider.settings,
      LAIMON_ID_AUDIENCE: provider.clientId,
      BOOTSTRAP_ADMIN_EMAIL: 'boss@hedgile.test',
    });
    sent = [];
    const mailer: Mailer = {
      send(message) {
        sent.push(message);
        return Promise.resolve({ sent: false });
      },
    };
    app = createApp({ db: () => db, fetch: provider.fetch, now: () => now, mailer });
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_anna',
      email: 'anna@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_bob',
      email: 'bob@x.test',
      role: 'user',
    });
    adminCookie = await signedInCookie(env, 'u_anna', 'org_hedgile');
    memberCookie = await signedInCookie(env, 'u_bob', 'org_hedgile');
  });

  const invite = (body: unknown, cookie = adminCookie) =>
    call(app, env, 'POST', '/api/access/invitations', { cookie, body });
  const view = async () =>
    (await (
      await call(app, env, 'GET', '/api/access', { cookie: adminCookie })
    ).json()) as AccessView;

  /** The real sign-in path: /auth/login, the (fake) LaimonID, /auth/callback. */
  async function signIn(user: { sub: string; email: string; emailVerified?: boolean }) {
    const login = await call(app, env, 'GET', '/auth/login');
    const cookie = login.headers
      .getSetCookie()
      .map((h) => h.split(';')[0]!)
      .join('; ');
    provider.queue(user);
    const callback = provider.authorize(login.headers.get('location')!);
    const url = new URL(callback);
    return call(app, env, 'GET', `${url.pathname}${url.search}`, { cookie });
  }

  it('AC1: a member gets 403 on the invite and revoke routes, and nothing is created', async () => {
    const res = await invite({ email: 'new@x.test' }, memberCookie);
    expect(res.status).toBe(403);
    expect((await view()).pending).toEqual([]);
    await invite({ email: 'new@x.test' });
    const id = (await view()).pending[0]!.membershipId;
    const del = await call(app, env, 'DELETE', `/api/access/invitations/${id}`, {
      cookie: memberCookie,
    });
    expect(del.status).toBe(403);
    expect((await view()).pending).toHaveLength(1);
  });

  it('AC2: the email is required and valid, the role defaults to member, names are optional', async () => {
    for (const body of [
      {},
      { email: '' },
      { email: 'not-an-email' },
      { email: 'a@x.test', role: 'boss' },
    ]) {
      expect((await invite(body)).status).toBe(400);
    }
    const bad = (await (await invite({ email: 'nope' })).json()) as {
      issues: Record<string, string>;
    };
    expect(bad.issues.email).toBeTruthy();
    expect((await view()).pending).toEqual([]);

    const res = await invite({ email: 'Dora@X.test', firstName: ' Dora ', lastName: '' });
    expect(res.status).toBe(201);
    expect((await view()).pending).toMatchObject([
      { email: 'dora@x.test', role: 'user', firstName: 'Dora', lastName: null },
    ]);
    await invite({ email: 'eve@x.test', role: 'admin' });
    expect((await view()).pending.find((p) => p.email === 'eve@x.test')?.role).toBe('admin');
  });

  it('AC3: a submitted invite is listed as pending with its email, role and invite time', async () => {
    await invite({ email: 'carol@x.test', role: 'user' });
    const pending = (await view()).pending;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ email: 'carol@x.test', role: 'user' });
    expect(pending[0]!.invitedAt).toBeTruthy();
    const audit = await db.first<{ details: { email: string; role: string } }>(
      "SELECT details FROM audit_log WHERE action = 'membership.invited'"
    );
    expect(audit?.details).toMatchObject({ email: 'carol@x.test', role: 'user' });
  });

  it('AC4: an invited person who signs in with that verified email gets the invited role', async () => {
    await invite({ email: 'Carol@X.test', role: 'admin' });
    const res = await signIn({ sub: 'sub-carol', email: 'carol@x.test', emailVerified: true });
    expect(res.headers.get('location')).toBe('/');
    const after = await view();
    expect(after.pending).toEqual([]);
    expect(after.people.find((p) => p.email === 'carol@x.test')).toMatchObject({ role: 'admin' });
  });

  it('AC4: an unverified email does not claim the invitation', async () => {
    await invite({ email: 'carol@x.test' });
    const res = await signIn({ sub: 'sub-carol', email: 'carol@x.test', emailVerified: false });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=no-access');
    expect((await view()).pending).toHaveLength(1);
  });

  it('AC5: someone who is not invited and not the configured admin cannot enter', async () => {
    await invite({ email: 'carol@x.test' });
    const res = await signIn({ sub: 'sub-x', email: 'stranger@x.test', emailVerified: true });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=no-access');
    const boss = await signIn({ sub: 'sub-boss', email: 'boss@hedgile.test', emailVerified: true });
    expect(boss.headers.get('location')).toBe('/');
  });

  it('AC6: inviting an existing member or an existing invitation (any case) says so with 409', async () => {
    const member = await invite({ email: 'BOB@x.test' });
    expect(member.status).toBe(409);
    expect(((await member.json()) as { issues: { email: string } }).issues.email).toMatch(
      /already/i
    );
    expect((await invite({ email: 'new@x.test' })).status).toBe(201);
    const again = await invite({ email: 'New@X.test' });
    expect(again.status).toBe(409);
    expect((await view()).pending).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('AC7: an admin revokes a pending invitation and that email can no longer sign in', async () => {
    await invite({ email: 'carol@x.test' });
    const id = (await view()).pending[0]!.membershipId;
    const res = await call(app, env, 'DELETE', `/api/access/invitations/${id}`, {
      cookie: adminCookie,
    });
    expect(res.status).toBe(200);
    expect((await view()).pending).toEqual([]);
    const audit = await db.first<{ details: { email: string; role: string } }>(
      "SELECT details FROM audit_log WHERE action = 'membership.invitation_withdrawn'"
    );
    expect(audit?.details).toEqual({ email: 'carol@x.test', role: 'user' });
    const attempt = await signIn({ sub: 'sub-carol', email: 'carol@x.test', emailVerified: true });
    expect(attempt.headers.get('location')).toBe('/auth/signed-out?reason=no-access');
  });

  it('AC7: a membership that is already claimed cannot be revoked, and an unknown id is 404', async () => {
    const res = await call(app, env, 'DELETE', '/api/access/invitations/mem_u_bob', {
      cookie: adminCookie,
    });
    expect(res.status).toBe(409);
    expect(await db.first('SELECT 1 FROM memberships WHERE id = $1', ['mem_u_bob'])).not.toBeNull();
    const missing = await call(app, env, 'DELETE', '/api/access/invitations/nope', {
      cookie: adminCookie,
    });
    expect(missing.status).toBe(404);
  });

  it('AC7: Recent changes words an invitation and its revocation', () => {
    const label = (k: string) => k;
    expect(
      describeChange('membership.invited', { email: 'c@x.test', role: 'user' }, label)
    ).toEqual({
      subject: 'Invitation of c@x.test',
      before: null,
      after: 'Invited as Member',
    });
    expect(
      describeChange('membership.invitation_withdrawn', { email: 'c@x.test', role: 'admin' }, label)
    ).toEqual({ subject: 'Invitation of c@x.test', before: 'Admin', after: 'Withdrawn' });
  });

  it('AC8: the invitation message goes to the mailer with the app link and the LaimonID sentence', async () => {
    const res = await invite({ email: 'carol@x.test', firstName: 'Carol' });
    const body = (await res.json()) as {
      sent: boolean;
      message: { subject: string; text: string };
    };
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'carol@x.test' });
    expect(sent[0]!.text).toContain('http://localhost/');
    expect(sent[0]!.text).toContain('sign in with LaimonID using this email address');
    expect(sent[0]!.text).toContain('Hello Carol,');
    // the API returns the same message and says it was not sent, so the admin can copy it
    expect(body.sent).toBe(false);
    expect(body.message).toEqual({ subject: sent[0]!.subject, text: sent[0]!.text });
  });

  it('AC8: the default mailer only logs recipient and subject, and reports not sent', async () => {
    const lines: string[] = [];
    const log = {
      info: (m: string, c?: Record<string, unknown>) => lines.push(`${m} ${JSON.stringify(c)}`),
    } as never;
    const result = await createLoggingMailer(log).send({
      to: 'a@x.test',
      subject: 'Hi',
      text: 'secret body',
    });
    expect(result).toEqual({ sent: false });
    expect(lines.join()).toContain('a@x.test');
    expect(lines.join()).not.toContain('secret body');
  });
});
