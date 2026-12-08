import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IntegrationsView } from '../integrations/integrations';
import { settingsSections } from '../settings/sections';
import {
  call,
  createTestEnv,
  seedOrgWithUser,
  signedInCookie,
  testApp,
  type TestApp,
} from '../test/context';
import { createTestR2 } from '../test/r2';
import { SECRETS } from '../test/secrets';

afterEach(() => vi.restoreAllMocks());

async function setup(env: Partial<Env> = {}): Promise<{
  t: TestApp;
  admin: string;
  member: string;
}> {
  const t = await testApp({ env });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u_admin',
    email: 'admin@x.test',
    role: 'admin',
  });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u_member',
    email: 'member@x.test',
    role: 'user',
  });
  return {
    t,
    admin: await signedInCookie(t.env, 'u_admin', 'org_hedgile'),
    member: await signedInCookie(t.env, 'u_member', 'org_hedgile'),
  };
}

async function get(t: TestApp, cookie?: string): Promise<IntegrationsView> {
  const res = await call(t.app, t.env, 'GET', '/api/integrations', { cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as IntegrationsView;
}

describe('/api/integrations (Settings > Integrations)', () => {
  it('AC1: each integration shows set / not set or working / failing', async () => {
    const { t, admin } = await setup({
      LAIMON_ID_CONNECTOR_CLIENT_ID: 'cli_connector',
      ANTHROPIC_API_KEY: SECRETS.ANTHROPIC_API_KEY,
    });
    const view = await get(t, admin);
    expect(view.connector).toEqual({
      url: 'http://localhost/mcp',
      clientIdSet: true,
      clientId: 'cli_connector',
      configured: true,
    });
    expect(view.laimonId).toEqual({
      issuer: 'https://id.laimon.test',
      issuerSet: true,
      clientIdSet: true,
      clientId: 'hedgile-test-client',
    });
    expect(view.storage).toEqual({ status: 'working' });
    expect(view.email.configured).toBe(false);
    expect(view.email.note).toMatch(/only logged/);
    expect(view.anthropic.keySet).toBe(true);
    expect(view.anthropic.note).toMatch(/No AI key on purpose/);
  });

  it('AC1: shows not set for everything that is missing', async () => {
    const { t, admin } = await setup({
      LAIMON_ID_CONNECTOR_CLIENT_ID: undefined,
      LAIMON_ID_ISSUER: undefined,
      LAIMON_ID_CLIENT_ID: undefined,
      ANTHROPIC_API_KEY: undefined,
    });
    const view = await get(t, admin);
    expect(view.connector.configured).toBe(false);
    expect(view.connector.clientIdSet).toBe(false);
    expect(view.laimonId).toMatchObject({ issuerSet: false, clientIdSet: false, issuer: null });
    expect(view.anthropic.keySet).toBe(false);
  });

  it('AC1: storage that cannot be written shows failing with the error message', async () => {
    const bucket = createTestR2();
    vi.spyOn(bucket, 'put').mockRejectedValue(new Error('bucket unavailable'));
    const { t, admin } = await setup({ ATTACHMENTS: bucket });
    expect((await get(t, admin)).storage).toEqual({
      status: 'failing',
      error: 'bucket unavailable',
    });
  });

  it('AC1: storage that does not give the probe back shows failing', async () => {
    const bucket = createTestR2();
    vi.spyOn(bucket, 'get').mockResolvedValue(null);
    const { t, admin } = await setup({ ATTACHMENTS: bucket });
    const view = await get(t, admin);
    expect(view.storage.status).toBe('failing');
  });

  it('AC2: document storage is checked live on every call, and leaves nothing behind', async () => {
    const bucket = createTestR2();
    const put = vi.spyOn(bucket, 'put');
    const del = vi.spyOn(bucket, 'delete');
    const { t, admin } = await setup({ ATTACHMENTS: bucket });
    await get(t, admin);
    expect(put).toHaveBeenCalledTimes(1);
    await get(t, admin);
    expect(put).toHaveBeenCalledTimes(2);
    expect(del).toHaveBeenCalledTimes(2);
    expect(bucket.keys()).toEqual([]);
    // the probe sits under a reserved key
    expect(String(put.mock.calls[0]?.[0])).toMatch(/^\.hedgile-probe\//);
  });

  it('AC2: storage that breaks later shows failing on the next call', async () => {
    const bucket = createTestR2();
    const { t, admin } = await setup({ ATTACHMENTS: bucket });
    expect((await get(t, admin)).storage.status).toBe('working');
    vi.spyOn(bucket, 'put').mockRejectedValue(new Error('gone'));
    expect((await get(t, admin)).storage.status).toBe('failing');
  });

  it('a member gets 403, and a signed-out request 401; the section is admin-only', async () => {
    const { t, member } = await setup();
    const res = await call(t.app, t.env, 'GET', '/api/integrations', { cookie: member });
    expect(res.status).toBe(403);
    const out = await call(t.app, t.env, 'GET', '/api/integrations');
    expect(out.status).toBe(401);
    expect(settingsSections.find((s) => s.path === 'integrations')?.adminOnly).toBe(true);
  });

  it('AC3: no secret value appears in the API response or in the logs', async () => {
    const lines: string[] = [];
    const record = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    vi.spyOn(console, 'log').mockImplementation(record);
    vi.spyOn(console, 'error').mockImplementation(record);
    vi.spyOn(console, 'warn').mockImplementation(record);
    vi.spyOn(console, 'info').mockImplementation(record);
    const bucket = createTestR2();
    const t0 = createTestEnv();
    const env = {
      ...t0,
      ...SECRETS,
      LOG_LEVEL: 'trace',
      ATTACHMENTS: bucket,
    } as Env;
    const { t, admin } = await setup(env);
    // a working check, then a failing one, so both paths log
    const working = await call(t.app, t.env, 'GET', '/api/integrations', { cookie: admin });
    const workingText = await working.text();
    vi.spyOn(bucket, 'put').mockRejectedValue(new Error('probe refused'));
    const failing = await call(t.app, t.env, 'GET', '/api/integrations', { cookie: admin });
    const failingText = await failing.text();
    const member = await call(t.app, t.env, 'GET', '/api/integrations', {
      cookie: await signedInCookie(t.env, 'u_member', 'org_hedgile'),
    });
    const everything = [workingText, failingText, await member.text(), ...lines].join('\n');
    expect(failingText).toContain('probe refused');
    for (const secret of Object.values(SECRETS)) {
      expect(everything).not.toContain(secret);
    }
    // not even the parts that identify them
    expect(everything).not.toContain('SECRET-DB-PASSWORD');
    expect(everything).not.toContain('SECRET-SESSION');
    expect(everything).not.toContain('SECRET-ANTHROPIC');
  });
});
