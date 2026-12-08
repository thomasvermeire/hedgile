/**
 * Test harness of the Claude connector: the real app on PGlite, a fake LaimonID that issues
 * connector access tokens, and a tiny JSON-RPC client (what the MCP inspector or claude.ai send).
 */
import { call, testApp, type TestApp } from '../test/context.js';
import {
  createFakeLaimonId,
  type AccessTokenOptions,
  type FakeLaimonId,
} from '../test/laimon-id.js';
import type { TestDb } from '../test/db.js';

export interface RpcBody {
  jsonrpc?: string;
  id?: unknown;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
  [key: string]: unknown;
}

export interface McpHarness extends TestApp {
  provider: FakeLaimonId;
  /** Add (or reuse) a person signed in to Hedgile through LaimonID, member of an organisation. */
  addUser(opts: {
    orgId: string;
    orgName: string;
    sub: string;
    email: string;
    name?: string;
    role?: 'admin' | 'user';
  }): Promise<string>;
  /** A connector access token for a person (by LaimonID subject). */
  token(sub: string, options?: Partial<AccessTokenOptions>): Promise<string>;
  /** One JSON-RPC request to POST /mcp with a bearer token. */
  rpc(
    method: string,
    params: unknown,
    options?: { token?: string | null; id?: number | string }
  ): Promise<{ status: number; headers: Headers; body: RpcBody }>;
  /** tools/call, returning the tool result (`structuredContent`, `isError`, `content`). */
  callTool<T = Record<string, unknown>>(
    token: string,
    name: string,
    args?: Record<string, unknown>
  ): Promise<{ isError: boolean; data: T; text: string }>;
}

export async function mcpHarness(
  opts: { now?: () => Date; env?: Partial<Env> } = {}
): Promise<McpHarness> {
  const provider = await createFakeLaimonId(opts.now ? { now: opts.now } : {});
  const t = await testApp({
    fetch: provider.fetch,
    env: { ...provider.settings, LAIMON_ID_AUDIENCE: provider.clientId, ...opts.env },
    ...(opts.now ? { now: opts.now } : {}),
  });
  return harnessOn(t, provider);
}

/** The harness on an app that already exists (e.g. one that `setupAppWith({ fetch: provider.fetch, env: provider.settings })` built). */
export function harnessOn(t: TestApp, provider: FakeLaimonId): McpHarness {
  const db: TestDb = t.db;
  const users = new Map<string, string>();

  const harness: McpHarness = {
    ...t,
    provider,
    async addUser(o) {
      let userId: string = users.get(o.sub) ?? '';
      const statements: { text: string; params: unknown[] }[] = [
        {
          text: 'INSERT INTO organisations (id, slug, name) VALUES ($1, $1, $2) ON CONFLICT DO NOTHING',
          params: [o.orgId, o.orgName],
        },
      ];
      if (!userId) {
        userId = `usr_${o.sub}`;
        users.set(o.sub, userId);
        statements.push({
          text: 'INSERT INTO users (id, issuer, subject, email, name) VALUES ($1, $2, $3, $4, $5)',
          params: [userId, provider.issuer, o.sub, o.email, o.name ?? null],
        });
      }
      statements.push({
        text: 'INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ($1, $2, $3, $4, $5)',
        params: [`mem_${userId}_${o.orgId}`, o.orgId, userId, o.email, o.role ?? 'user'],
      });
      await db.batch(statements);
      return userId;
    },
    token: (sub, options = {}) => provider.issueAccessToken({ sub, ...options }),
    async rpc(method, params, options = {}) {
      const headers: Record<string, string> = { Accept: 'application/json, text/event-stream' };
      if (options.token !== null && options.token !== undefined) {
        headers.Authorization = `Bearer ${options.token}`;
      }
      const res = await call(t.app, t.env, 'POST', '/mcp', {
        headers,
        body: { jsonrpc: '2.0', id: options.id ?? 1, method, params },
      });
      const text = await res.text();
      return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
    },
    async callTool<T = Record<string, unknown>>(token: string, name: string, args = {}) {
      const res = await harness.rpc('tools/call', { name, arguments: args }, { token });
      if (res.status !== 200 || !res.body.result) {
        throw new Error(`tools/call ${name} answered ${res.status}: ${JSON.stringify(res.body)}`);
      }
      const result = res.body.result as {
        isError?: boolean;
        structuredContent?: T;
        content?: { text?: string }[];
      };
      return {
        isError: result.isError === true,
        data: result.structuredContent as T,
        text: result.content?.[0]?.text ?? '',
      };
    },
  };
  return harness;
}
