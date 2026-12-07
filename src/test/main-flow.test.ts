/**
 * The main user flow, end to end through the real Hono app (the Worker's request
 * handler) with a fake LaimonID: the first admin signs in, lands in organisation
 * Hedgile, sees the menu, adds a material, sets a reporting currency, invites a
 * colleague who then signs in with LaimonID, and signs out.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionInfo } from '../navigation/session';
import type { TestDb } from './db';
import { runSqlFile } from './db';
import { createFakeLaimonId, type FakeLaimonId } from './laimon-id';
import { testApp, type TestApp } from './context';

const ORIGIN = 'http://localhost';
const ADMIN = 'admin@hedgile.test';

type Jar = Map<string, string>;

/** Merge Set-Cookie headers into a cookie jar (name=value only). */
function store(jar: Jar, res: Response): void {
  for (const header of res.headers.getSetCookie()) {
    const [pair] = header.split(';');
    const [name, ...value] = (pair ?? '').split('=');
    if (!name) continue;
    if (value.join('=') === '' || /max-age=0|expires=thu, 01 jan 1970/i.test(header)) {
      jar.delete(name);
    } else jar.set(name, value.join('='));
  }
}
const cookies = (jar: Jar) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

describe('main user flow', () => {
  let t: TestApp;
  let db: TestDb;
  let provider: FakeLaimonId;

  async function send(jar: Jar, method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = { Cookie: cookies(jar) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await t.app.request(
      `${ORIGIN}${path}`,
      { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
      t.env
    );
    store(jar, res);
    return res;
  }

  /** The browser round trip: /auth/login → LaimonID → /auth/callback. */
  async function signIn(
    jar: Jar,
    user: { sub: string; email: string; name?: string },
    returnTo = '/'
  ) {
    const login = await send(jar, 'GET', `/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
    expect(login.status).toBe(302);
    provider.queue(user);
    const callback = provider.authorize(login.headers.get('location') ?? '');
    return send(jar, 'GET', callback.slice(ORIGIN.length));
  }

  beforeEach(async () => {
    provider = await createFakeLaimonId();
    t = await testApp({
      fetch: provider.fetch,
      env: { ...provider.settings, BOOTSTRAP_ADMIN_EMAIL: ADMIN, LAIMON_ID_AUDIENCE: undefined },
    });
    db = t.db;
    await runSqlFile(db, 'db/reset-demo.sql');
  });

  it('AC1 AC3 AC4 AC5 first admin signs in with LaimonID, works in Hedgile, invites a colleague and signs out', async () => {
    const admin: Jar = new Map();

    // Health is public; the API is not.
    const health = await send(admin, 'GET', '/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, database: 'up' });
    expect((await send(admin, 'GET', '/api/session')).status).toBe(401);

    // The bootstrap admin signs in through LaimonID and comes back where they started.
    const back = await signIn(
      admin,
      { sub: 'sub-admin', email: ADMIN, name: 'First Admin' },
      '/master-data/materials'
    );
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/master-data/materials');

    // The shell: organisation Hedgile, admin, the menu with an active metal reference.
    const session = (await (await send(admin, 'GET', '/api/session')).json()) as SessionInfo;
    expect(session.organisation.name).toBe('Hedgile');
    expect(session.role).toBe('admin');
    expect(session.user.email).toBe(ADMIN);
    expect(JSON.stringify(session.menu)).toContain('LME Nickel Cash Settlement');

    // Master data: add a material, then see it listed.
    const created = await send(admin, 'POST', '/api/materials', {
      code: 'CU-CATH',
      name: 'Copper cathodes',
      metal: 'Copper',
    });
    expect(created.status).toBe(201);
    const { materials } = (await (await send(admin, 'GET', '/api/materials')).json()) as {
      materials: { code: string }[];
    };
    expect(materials.map((m) => m.code)).toContain('CU-CATH');

    // Currencies: set the legal entity's reporting currency; it is audited.
    const currency = await send(
      admin,
      'PUT',
      '/api/currencies/companies/co_hedgile_limited/reporting-currency',
      {
        reportingCurrency: 'EUR',
      }
    );
    expect(currency.status).toBe(200);
    const audited = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE organisation_id = 'org_hedgile' AND object_id = 'co_hedgile_limited'"
    );
    expect(audited.map((a) => a.action)).toContain('company.reporting_currency_set');

    // Invite a colleague by email; there is no password to set.
    const invite = await send(admin, 'POST', '/api/settings/members', {
      email: 'Colleague@Hedgile.test',
      role: 'user',
    });
    expect(invite.status).toBe(201);

    // The colleague signs in with LaimonID and claims the invitation as a user.
    const colleague: Jar = new Map();
    expect(
      (
        await signIn(colleague, { sub: 'sub-colleague', email: 'colleague@hedgile.test' })
      ).headers.get('location')
    ).toBe('/');
    const theirs = (await (await send(colleague, 'GET', '/api/session')).json()) as SessionInfo;
    expect(theirs).toMatchObject({ role: 'user', organisation: { id: 'org_hedgile' } });
    // ... and cannot do admin things.
    expect(
      (
        await send(
          colleague,
          'PUT',
          '/api/currencies/companies/co_hedgile_limited/reporting-currency',
          { reportingCurrency: 'USD' }
        )
      ).status
    ).toBe(403);

    // Someone without an invitation is refused.
    const stranger: Jar = new Map();
    const refused = await signIn(stranger, {
      sub: 'sub-stranger',
      email: 'stranger@elsewhere.test',
    });
    expect(refused.headers.get('location')).toBe('/auth/signed-out?reason=no-access');
    expect((await send(stranger, 'GET', '/api/session')).status).toBe(401);

    // Sign out: the session cookie is gone and the API refuses again.
    const out = await send(admin, 'POST', '/auth/logout');
    expect(out.status).toBe(200);
    expect((await send(admin, 'GET', '/api/session')).status).toBe(401);
  });

  it('AC3 only sends people to pages on this site after sign-in', async () => {
    const jar: Jar = new Map();
    const res = await signIn(jar, { sub: 'sub-admin', email: ADMIN }, 'https://evil.example/steal');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
  });
});
