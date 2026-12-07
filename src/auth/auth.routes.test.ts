import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { getConfig } from '../config/env';
import type { Db } from '../db/client';
import type { AppEnv } from '../server/types';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import { createTestDb, type TestDb } from '../test/db';
import { createLogger } from '../utils/logger';
import authRoutes, { oidcCookieName } from './auth.routes';
import { resetLaimonIdCache } from './laimon-id';
import { SESSION_COOKIE, verifySession } from './session';

const origin = 'https://hedgile.test';
const secret = 'x'.repeat(40);
const now = new Date('2026-05-01T09:00:00Z');

let db: TestDb;
let provider: FakeLaimonId;

function buildApp(envOverrides: Record<string, string | undefined> = {}, fetchFn?: typeof fetch) {
  const env = {
    APP_ENV: 'production',
    LOG_LEVEL: 'error',
    SESSION_SECRET: secret,
    DATABASE_URL: 'postgresql://test:test@localhost/test',
    ...provider.settings,
    BOOTSTRAP_ADMIN_EMAIL: 'boss@hedgile.test',
    ...envOverrides,
  } as unknown as Env;
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('deps', { db: () => db as Db, fetch: fetchFn ?? provider.fetch, now: () => now });
    c.set('config', getConfig(c.env));
    c.set('db', db);
    c.set('logger', createLogger('error'));
    await next();
  });
  app.route('/auth', authRoutes);
  return {
    request: (path: string, init: RequestInit = {}) => app.request(`${origin}${path}`, init, env),
  };
}

/** The name=value pairs of a response's Set-Cookie headers, as a Cookie request header. */
function cookieHeader(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((h) => h.split(';')[0]!)
    .filter((pair) => !pair.endsWith('='))
    .join('; ');
}

async function startLogin(app: ReturnType<typeof buildApp>, returnTo?: string) {
  const res = await app.request(
    `/auth/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`
  );
  return { res, location: res.headers.get('location')!, cookie: cookieHeader(res) };
}

beforeEach(async () => {
  resetLaimonIdCache();
  db = await createTestDb();
  provider = await createFakeLaimonId({ now: () => now });
});

describe('GET /auth/login', () => {
  it('redirects to LaimonID with PKCE, state and nonce, and sets a short-lived signed cookie', async () => {
    const { res, location } = await startLogin(buildApp());
    expect(res.status).toBe(302);
    const url = new URL(location);
    expect(url.origin).toBe(provider.issuer);
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/auth/callback`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    const setCookie = res.headers.getSetCookie().join('\n');
    expect(setCookie).toContain(`${oidcCookieName(url.searchParams.get('state')!)}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/Max-Age=600/i);
  });

  it('answers 503 with a page when LaimonID is not configured', async () => {
    const app = buildApp({ LAIMON_ID_ISSUER: undefined, LAIMON_ID_CLIENT_ID: undefined });
    const res = await app.request('/auth/login');
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('Sign-in is not configured yet');
  });

  it('goes to the error page when the provider cannot be reached', async () => {
    const down: typeof fetch = async () => new Response('nope', { status: 500 });
    const res = await buildApp({}, down).request('/auth/login');
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
  });
});

describe('GET /auth/callback', () => {
  async function signIn(
    user: { sub: string; email: string; name?: string },
    returnTo?: string,
    app = buildApp()
  ) {
    const login = await startLogin(app, returnTo);
    provider.queue(user);
    const callback = provider.authorize(login.location);
    const path = callback.slice(origin.length);
    const res = await app.request(path, { headers: { Cookie: login.cookie } });
    return { res, login, path, app };
  }

  it('signs in the bootstrap admin, sets the session cookie and goes to returnTo', async () => {
    const { res, login } = await signIn(
      { sub: 'sub-boss', email: 'Boss@Hedgile.test', name: 'Boss' },
      '/settings/books'
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/settings/books');
    const setCookie = res.headers.getSetCookie();
    const session = setCookie.find((h) => h.startsWith(`${SESSION_COOKIE}=`))!;
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(/Secure/i);
    expect(session).toMatch(/Max-Age=2592000/i);
    const value = session.split(';')[0]!.slice(SESSION_COOKIE.length + 1);
    const data = await verifySession(secret, value, now);
    expect(data).toMatchObject({ organisationId: 'org_hedgile', sessionVersion: 0 });
    const user = await db.first<{ id: string; email: string; name: string }>(
      'SELECT id, email, name FROM users'
    );
    expect(user).toMatchObject({ id: data!.userId, email: 'boss@hedgile.test', name: 'Boss' });
    // the one-time cookie is cleared
    const state = new URL(login.location).searchParams.get('state')!;
    expect(setCookie.some((h) => h.startsWith(`${oidcCookieName(state)}=;`))).toBe(true);
  });

  it('claims an invitation', async () => {
    await db.execute(
      `INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ('inv', 'org_hedgile', NULL, 'ann@x.test', 'user')`
    );
    const { res } = await signIn({ sub: 'sub-ann', email: 'ann@x.test' });
    expect(res.headers.get('location')).toBe('/');
    expect(await db.first('SELECT user_id FROM memberships WHERE id = $1', ['inv'])).not.toEqual({
      user_id: null,
    });
  });

  it('ignores an unsafe returnTo', async () => {
    const { res } = await signIn(
      { sub: 'sub-boss', email: 'boss@hedgile.test' },
      'https://evil.test/'
    );
    expect(res.headers.get('location')).toBe('/');
  });

  it('refuses a person without an invitation: no session, no-access page', async () => {
    const { res } = await signIn({ sub: 'sub-x', email: 'stranger@x.test' });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=no-access');
    expect(
      res.headers
        .getSetCookie()
        .some((h) => h.startsWith(`${SESSION_COOKIE}=`) && !h.startsWith(`${SESSION_COOKIE}=;`))
    ).toBe(false);
  });

  it('completes a sign-in when another one was started at the same time (two tabs or two requests)', async () => {
    const app = buildApp();
    // The browser follows the first redirect, but the second /auth/login answers later and its
    // cookie is stored too; the first sign-in must still complete.
    const first = await startLogin(app, '/settings/books');
    const second = await startLogin(app, '/');
    provider.queue({ sub: 'sub-boss', email: 'boss@hedgile.test' });
    const path = provider.authorize(first.location).slice(origin.length);
    // Like a browser's cookie jar: a cookie with the same name is replaced by the later one.
    const jar = new Map<string, string>();
    for (const pair of `${first.cookie}; ${second.cookie}`.split('; ')) {
      const [name, ...value] = pair.split('=');
      jar.set(name!, value.join('='));
    }
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await app.request(path, { headers: { Cookie: cookie } });
    expect(res.headers.get('location')).toBe('/settings/books');
    expect(res.headers.getSetCookie().some((h) => h.startsWith(`${SESSION_COOKIE}=`))).toBe(true);
  });

  it('refuses a wrong state', async () => {
    const app = buildApp();
    const login = await startLogin(app);
    provider.queue({ sub: 's', email: 'boss@hedgile.test' });
    const callback = new URL(provider.authorize(login.location));
    callback.searchParams.set('state', 'tampered');
    const res = await app.request(callback.pathname + callback.search, {
      headers: { Cookie: login.cookie },
    });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
    expect(provider.tokenRequests).toHaveLength(0);
  });

  it('refuses a callback without the sign-in cookie', async () => {
    const app = buildApp();
    const login = await startLogin(app);
    provider.queue({ sub: 's', email: 'boss@hedgile.test' });
    const path = provider.authorize(login.location).slice(origin.length);
    const res = await app.request(path);
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
  });

  it('refuses a callback carrying a provider error', async () => {
    const app = buildApp();
    const login = await startLogin(app);
    const path = provider.deny(login.location).slice(origin.length);
    const res = await app.request(path, { headers: { Cookie: login.cookie } });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
  });

  it('refuses an id token with the wrong nonce, audience or an expired one', async () => {
    for (const tamper of [
      { nonce: 'other' },
      { audience: 'someone' },
      { expiresInSeconds: -7200 },
    ]) {
      const app = buildApp();
      const login = await startLogin(app);
      provider.queue({ sub: 'sub-boss', email: 'boss@hedgile.test' }, tamper);
      const path = provider.authorize(login.location).slice(origin.length);
      const res = await app.request(path, { headers: { Cookie: login.cookie } });
      expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
    }
    expect(await db.query('SELECT id FROM users')).toHaveLength(0);
  });

  it('refuses when the token endpoint fails', async () => {
    const app = buildApp();
    const login = await startLogin(app);
    provider.failNextToken(500);
    const path = provider.authorize(login.location).slice(origin.length);
    const res = await app.request(path, { headers: { Cookie: login.cookie } });
    expect(res.headers.get('location')).toBe('/auth/signed-out?reason=error');
  });

  it('does not let a callback be replayed', async () => {
    const { path, login, app } = await signIn({ sub: 'sub-boss', email: 'boss@hedgile.test' });
    const replay = await app.request(path, { headers: { Cookie: login.cookie } });
    expect(replay.headers.get('location')).toBe('/auth/signed-out?reason=error');
  });
});

describe('POST /auth/logout', () => {
  it('clears the session and returns the LaimonID end-session URL', async () => {
    const res = await buildApp().request('/auth/logout', { method: 'POST' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { redirectTo: string };
    const url = new URL(body.redirectTo);
    expect(url.origin).toBe(provider.issuer);
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${origin}/auth/signed-out`);
    expect(res.headers.getSetCookie().join('\n')).toMatch(new RegExp(`${SESSION_COOKIE}=;`));
  });

  it('falls back to the signed-out page without an end-session endpoint or configuration', async () => {
    const bare = await createFakeLaimonId({ endSession: false });
    provider = bare;
    const res = await buildApp().request('/auth/logout', { method: 'POST' });
    expect(await res.json()).toEqual({ redirectTo: '/auth/signed-out' });
    const unconfigured = buildApp({ LAIMON_ID_ISSUER: undefined, LAIMON_ID_CLIENT_ID: undefined });
    expect(await (await unconfigured.request('/auth/logout', { method: 'POST' })).json()).toEqual({
      redirectTo: '/auth/signed-out',
    });
  });
});
