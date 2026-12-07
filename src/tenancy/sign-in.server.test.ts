import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../test/db';
import { findMembership, HEDGILE_ORG_ID } from './membership.server';
import { signInWithLaimonId, type SignInClaims } from './sign-in.server';

const issuer = 'https://id.test';
const now = new Date('2026-03-01T10:00:00.000Z');
const claims = (over: Partial<SignInClaims> = {}): SignInClaims => ({
  issuer,
  subject: 'sub-ann',
  email: 'Ann@Hedgile.test',
  emailVerified: true,
  name: 'Ann',
  ...over,
});
const options = { bootstrapAdminEmail: 'boss@hedgile.test', now };

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  await db.execute(`INSERT INTO organisations (id, slug, name) VALUES ('org_a', 'a', 'Acme')`);
});

const invite = (org: string, email: string, role = 'user', id = `inv_${org}`) =>
  db.execute(
    `INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ($1, $2, NULL, $3, $4)`,
    [id, org, email, role]
  );
const actions = async (org: string) =>
  (
    await db.query<{ action: string }>(
      'SELECT action FROM audit_log WHERE organisation_id = $1 ORDER BY created_at, id',
      [org]
    )
  ).map((r) => r.action);

describe('signInWithLaimonId', () => {
  it('refuses someone with no invitation, but remembers the user', async () => {
    expect(await signInWithLaimonId(db, claims(), options)).toEqual({
      ok: false,
      reason: 'no-access',
    });
    expect(
      await db.first('SELECT id FROM users WHERE issuer = $1 AND subject = $2', [issuer, 'sub-ann'])
    ).not.toBeNull();
    expect(await db.query('SELECT id FROM memberships')).toHaveLength(0);
  });

  it('claims an invitation, matching the email in any case', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test', 'admin');
    const result = await signInWithLaimonId(db, claims(), options);
    expect(result).toMatchObject({ ok: true, organisationId: HEDGILE_ORG_ID, sessionVersion: 0 });
    if (!result.ok) return;
    expect(await findMembership(db, result.userId, HEDGILE_ORG_ID)).toMatchObject({
      role: 'admin',
    });
    const user = await db.first<{ email: string; name: string; last: string }>(
      `SELECT email, name, last_sign_in_at AS last FROM users WHERE id = $1`,
      [result.userId]
    );
    expect(user).toEqual({ email: 'ann@hedgile.test', name: 'Ann', last: now.toISOString() });
    expect(await actions(HEDGILE_ORG_ID)).toEqual(['membership.claimed', 'user.signed_in']);
  });

  it('signs the same person in again as the same user, and refreshes email and name', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test');
    const first = await signInWithLaimonId(db, claims(), options);
    const second = await signInWithLaimonId(
      db,
      claims({ email: 'ann.new@hedgile.test', name: 'Ann B' }),
      options
    );
    expect(first.ok && second.ok && first.userId === second.userId).toBe(true);
    expect(await db.query('SELECT id FROM users')).toHaveLength(1);
    expect(await db.first('SELECT email, name FROM users')).toEqual({
      email: 'ann.new@hedgile.test',
      name: 'Ann B',
    });
  });

  it('claims invitations to several organisations and picks the first by name', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test', 'user', 'i1');
    await invite('org_a', 'ann@hedgile.test', 'admin', 'i2');
    const result = await signInWithLaimonId(db, claims(), options);
    expect(result).toMatchObject({ ok: true, organisationId: 'org_a' });
    expect(await actions('org_a')).toContain('membership.claimed');
    expect(await actions(HEDGILE_ORG_ID)).toContain('membership.claimed');
  });

  it('does not claim an invitation for another email', async () => {
    await invite(HEDGILE_ORG_ID, 'someone.else@hedgile.test');
    expect(await signInWithLaimonId(db, claims(), options)).toMatchObject({ ok: false });
    expect(
      await db.first(
        `SELECT id FROM memberships WHERE user_id IS NULL AND email = 'someone.else@hedgile.test'`
      )
    ).not.toBeNull();
  });

  it('does not claim invitations on an unverified email', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test');
    expect(await signInWithLaimonId(db, claims({ emailVerified: false }), options)).toEqual({
      ok: false,
      reason: 'no-access',
    });
  });

  it('makes the bootstrap admin admin of Hedgile, once', async () => {
    const boss = claims({ subject: 'sub-boss', email: ' Boss@Hedgile.test ', name: 'Boss' });
    const result = await signInWithLaimonId(db, boss, options);
    expect(result).toMatchObject({ ok: true, organisationId: HEDGILE_ORG_ID });
    if (!result.ok) return;
    expect(await findMembership(db, result.userId, HEDGILE_ORG_ID)).toMatchObject({
      role: 'admin',
    });
    expect(await actions(HEDGILE_ORG_ID)).toEqual(['membership.bootstrap_admin', 'user.signed_in']);
    // second sign-in: no new membership
    await signInWithLaimonId(db, boss, options);
    expect(await db.query('SELECT id FROM memberships')).toHaveLength(1);
  });

  it('does not bootstrap an unverified email, or anyone else', async () => {
    expect(
      await signInWithLaimonId(
        db,
        claims({ email: 'boss@hedgile.test', emailVerified: false }),
        options
      )
    ).toMatchObject({ ok: false });
    expect(await signInWithLaimonId(db, claims({ subject: 'x' }), options)).toMatchObject({
      ok: false,
    });
    expect(
      await signInWithLaimonId(db, claims({ email: 'boss@hedgile.test' }), {
        ...options,
        bootstrapAdminEmail: undefined,
      })
    ).toMatchObject({ ok: false });
    expect(await db.query('SELECT id FROM memberships')).toHaveLength(0);
  });

  it('lets an invitation win over bootstrap', async () => {
    await invite(HEDGILE_ORG_ID, 'boss@hedgile.test', 'user');
    const result = await signInWithLaimonId(db, claims({ email: 'boss@hedgile.test' }), options);
    expect(result.ok).toBe(true);
    // the invitation (role user) was claimed; bootstrap did not override it
    expect(await db.first('SELECT role FROM memberships')).toEqual({ role: 'user' });
  });

  it('returns the current session_version', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test');
    const first = await signInWithLaimonId(db, claims(), options);
    if (!first.ok) throw new Error('expected sign-in');
    await db.execute('UPDATE users SET session_version = 4 WHERE id = $1', [first.userId]);
    expect(await signInWithLaimonId(db, claims(), options)).toMatchObject({
      ok: true,
      sessionVersion: 4,
    });
  });

  it('keeps people with the same subject at different issuers apart', async () => {
    await invite(HEDGILE_ORG_ID, 'ann@hedgile.test');
    await signInWithLaimonId(db, claims(), options);
    expect(
      await signInWithLaimonId(
        db,
        claims({ issuer: 'https://other.test', email: 'zed@x.test' }),
        options
      )
    ).toMatchObject({ ok: false });
    expect(await db.query('SELECT id FROM users')).toHaveLength(2);
  });
});
