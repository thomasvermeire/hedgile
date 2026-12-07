import type { Hono } from 'hono';
import { SESSION_COOKIE, signSession } from '../auth/session.js';
import type { AppEnv } from '../server/types.js';
import { createApp } from '../server/app.js';
import { createTestDb, type TestDb } from './db.js';
import { createTestR2 } from './r2.js';

export function createTestEnv(overrides: Partial<Env> = {}): Env {
  return {
    ATTACHMENTS: createTestR2(),
    ASSETS: { fetch: async () => new Response('asset') } as unknown as Fetcher,
    APP_ENV: 'test',
    LOG_LEVEL: 'error',
    DATABASE_URL: 'postgresql://test:test@localhost/test',
    SESSION_SECRET: 's'.repeat(32),
    BOOTSTRAP_ADMIN_EMAIL: 'admin@hedgile.test',
    LAIMON_ID_ISSUER: 'https://id.laimon.test',
    LAIMON_ID_CLIENT_ID: 'hedgile-test-client',
    LAIMON_ID_AUDIENCE: 'hedgile-test-client',
    LAIMON_MODEL: 'claude-opus-5-5',
    ...overrides,
  } as Env;
}

export interface TestApp {
  app: Hono<AppEnv>;
  env: Env;
  db: TestDb;
}

/** The real Hono app on a fresh PGlite database with every migration applied. */
export async function testApp(
  opts: { fetch?: typeof fetch; now?: () => Date; env?: Partial<Env> } = {}
): Promise<TestApp> {
  const db = await createTestDb();
  const env = createTestEnv(opts.env);
  const app = createApp({
    db: () => db,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.now ? { now: opts.now } : {}),
  });
  return { app, env, db };
}

/** A Cookie header value for a signed-in session, as the LaimonID callback would set it. */
export async function signedInCookie(
  env: Env,
  userId: string,
  organisationId: string,
  sessionVersion = 0
): Promise<string> {
  const value = await signSession(env.SESSION_SECRET, { userId, organisationId, sessionVersion });
  return `${SESSION_COOKIE}=${value}`;
}

/** Create an organisation with one user (signed in through LaimonID) in it. */
export async function seedOrgWithUser(
  db: TestDb,
  opts: {
    orgId: string;
    orgName: string;
    userId: string;
    email: string;
    role?: 'admin' | 'user';
  }
): Promise<void> {
  await db.batch([
    {
      text: 'INSERT INTO organisations (id, slug, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      params: [opts.orgId, opts.orgId, opts.orgName],
    },
    {
      text: "INSERT INTO users (id, issuer, subject, email) VALUES ($1, 'https://id.laimon.test', $2, $3)",
      params: [opts.userId, opts.userId, opts.email],
    },
    {
      text: 'INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ($1, $2, $3, $4, $5)',
      params: [`mem_${opts.userId}`, opts.orgId, opts.userId, opts.email, opts.role ?? 'user'],
    },
  ]);
}

/** Send a request through the app (a JSON body is serialised). */
export async function call(
  app: Hono<AppEnv>,
  env: Env,
  method: string,
  path: string,
  opts: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {}
): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.cookie) headers.Cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  return app.request(`http://localhost${path}`, { method, headers, body }, env);
}

/** Alias of `call`. */
export const request = call;
