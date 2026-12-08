import { describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

async function setup(env: Partial<Env> = {}) {
  const t = await testApp({ env });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u_anna',
    email: 'anna@x.test',
    role: 'user',
  });
  return { t, cookie: await signedInCookie(t.env, 'u_anna', 'org_hedgile') };
}

describe('/api/claude/status', () => {
  it('AC2: gives the connector address and configured when issuer and connector client are set', async () => {
    const { t, cookie } = await setup({ LAIMON_ID_CONNECTOR_CLIENT_ID: 'cli_connector' });
    const res = await call(t.app, t.env, 'GET', '/api/claude/status', { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      connectorUrl: 'http://localhost/mcp',
      configured: true,
    });
  });

  it('AC2: is not configured without the connector client id, or without the issuer', async () => {
    const a = await setup({ LAIMON_ID_CONNECTOR_CLIENT_ID: undefined });
    const resA = await call(a.t.app, a.t.env, 'GET', '/api/claude/status', { cookie: a.cookie });
    expect(((await resA.json()) as { configured: boolean }).configured).toBe(false);
    const b = await setup({ LAIMON_ID_CONNECTOR_CLIENT_ID: 'cli_x', LAIMON_ID_ISSUER: undefined });
    const resB = await call(b.t.app, b.t.env, 'GET', '/api/claude/status', { cookie: b.cookie });
    expect(((await resB.json()) as { configured: boolean }).configured).toBe(false);
  });

  it('answers 401 when signed out', async () => {
    const { t } = await setup();
    const res = await call(t.app, t.env, 'GET', '/api/claude/status');
    expect(res.status).toBe(401);
  });
});
