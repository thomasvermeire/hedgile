import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../test/context';
import { createFakeLaimonId } from '../test/laimon-id';
import { mcpHarness, type McpHarness } from './test-support';

let h: McpHarness;
let token: string;

beforeEach(async () => {
  h = await mcpHarness();
  await h.addUser({
    orgId: 'org_a',
    orgName: 'Alpha',
    sub: 'sub-ann',
    email: 'ann@alpha.test',
    name: 'Ann',
    role: 'admin',
  });
  token = await h.token('sub-ann');
});

const challengeOf = (headers: Headers) => headers.get('WWW-Authenticate') ?? '';

describe('MCP connector: LaimonID sign-in (AC1)', () => {
  it('AC1: the protected resource metadata points claude.ai at LaimonID', async () => {
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const res = await call(h.app, h.env, 'GET', path);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toEqual({
        resource: 'http://localhost/mcp',
        authorization_servers: [h.provider.issuer],
        bearer_methods_supported: ['header'],
        scopes_supported: ['openid', 'profile', 'email'],
      });
    }
    // the authorization server it names answers with the sign-in page claude.ai sends the person to
    const discovery = await h.provider.fetch(
      `${h.provider.issuer}/.well-known/openid-configuration`
    );
    const doc = (await discovery.json()) as { authorization_endpoint: string };
    expect(doc.authorization_endpoint).toBe(`${h.provider.issuer}/oauth2/authorize`);
  });

  it('AC1: a request without a token is told where to sign in', async () => {
    const res = await h.rpc('initialize', {}, { token: null });
    expect(res.status).toBe(401);
    expect(challengeOf(res.headers)).toBe(
      'Bearer resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"'
    );
  });

  it('AC1: a signed-in person connects and Claude receives the conventions', async () => {
    const res = await h.rpc('initialize', { protocolVersion: '2025-06-18' }, { token });
    expect(res.status).toBe(200);
    const result = res.body.result as {
      instructions: string;
      serverInfo: { name: string; icons: { src: string; mimeType: string }[] };
    };
    expect(result.serverInfo.name).toBe('hedgile');
    expect(result.instructions).toMatch(/decimal strings/);
    expect(result.instructions).toMatch(/null, never 0/);
    expect(result.instructions).toMatch(/`url`/);
    expect(result.instructions).toMatch(/get_help/);
  });

  it('gives Claude the Hedgile icon, not a guess from the domain', async () => {
    const res = await h.rpc('initialize', { protocolVersion: '2025-06-18' }, { token });
    const info = (res.body.result as { serverInfo: { icons: { src: string; mimeType: string }[] } })
      .serverInfo;
    expect(info.icons.map((i) => i.src)).toEqual([
      'http://localhost/favicon.svg',
      'http://localhost/icon-192.png',
      'http://localhost/icon-512.png',
    ]);
    const files = readdirSync(join(process.cwd(), 'public'));
    for (const file of [
      'favicon.svg',
      'favicon.ico',
      'icon-192.png',
      'icon-512.png',
      'apple-touch-icon.png',
    ]) {
      expect(files).toContain(file);
    }
  });

  it('AC1: without the issuer or the connector client id /mcp says it is not configured', async () => {
    const off = await mcpHarness({ env: { LAIMON_ID_CONNECTOR_CLIENT_ID: undefined } });
    const res = await call(off.app, off.env, 'POST', '/mcp', {
      body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ message: 'The Claude connector is not configured' });
    const meta = await call(off.app, off.env, 'GET', '/.well-known/oauth-protected-resource');
    expect(meta.status).toBe(503);
  });
});

describe('MCP connector: tokens (AC2)', () => {
  it('AC2: no token, a malformed token and an opaque token are refused with 401', async () => {
    for (const bad of [null, 'nonsense', 'opaque-access-token-123']) {
      const res = await h.rpc('ping', {}, { token: bad });
      expect(res.status).toBe(401);
      expect(challengeOf(res.headers)).toContain('resource_metadata=');
    }
  });

  it('AC2: a token for the web client, or any other audience, is refused with 401', async () => {
    for (const audience of [h.provider.clientId, 'someone-else', ['x', 'y']]) {
      const bad = await h.token('sub-ann', { audience });
      const res = await h.rpc('ping', {}, { token: bad });
      expect(res.status).toBe(401);
      expect(challengeOf(res.headers)).toContain('error="invalid_token"');
    }
  });

  it('AC2: a token from another issuer, or signed with another key, is refused', async () => {
    const other = await createFakeLaimonId();
    const foreign = await other.issueAccessToken({
      sub: 'sub-ann',
      audience: h.provider.connectorClientId,
    });
    expect((await h.rpc('ping', {}, { token: foreign })).status).toBe(401);
    const wrongIssuer = await h.token('sub-ann', { issuer: 'https://evil.test' });
    expect((await h.rpc('ping', {}, { token: wrongIssuer })).status).toBe(401);
  });

  it('AC2: a token that is not valid yet is refused', async () => {
    const early = await h.token('sub-ann', { notBeforeInSeconds: 3600 });
    expect((await h.rpc('ping', {}, { token: early })).status).toBe(401);
  });

  it('AC2: the RFC 8707 resource address is an accepted audience, and so is LAIMON_ID_CONNECTOR_AUDIENCE', async () => {
    const byResource = await h.token('sub-ann', { audience: 'http://localhost/mcp' });
    expect((await h.rpc('ping', {}, { token: byResource })).status).toBe(200);

    const custom = await mcpHarness({ env: { LAIMON_ID_CONNECTOR_AUDIENCE: 'hedgile-mcp' } });
    await custom.addUser({ orgId: 'org_a', orgName: 'Alpha', sub: 's', email: 's@a.test' });
    const ok = await custom.token('s', { audience: 'hedgile-mcp' });
    expect((await custom.rpc('ping', {}, { token: ok })).status).toBe(200);
  });
});

describe('MCP connector: another organisation (AC3)', () => {
  it('AC3: a person sees only their own organisations, and cannot ask for another one', async () => {
    await h.addUser({
      orgId: 'org_b',
      orgName: 'Beta',
      sub: 'sub-bob',
      email: 'bob@beta.test',
      name: 'Bob',
    });
    const bob = await h.token('sub-bob');
    const who = await h.callTool<{ organisations: { id: string }[] }>(bob, 'whoami');
    expect(who.data.organisations.map((o) => o.id)).toEqual(['org_b']);
    expect(JSON.stringify(who.data)).not.toContain('org_a');
  });

  it('AC3: a person who has not signed in to Hedgile, or has no organisation, is refused with 403', async () => {
    const stranger = await h.token('sub-nobody');
    const res = await h.rpc('ping', {}, { token: stranger });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'not_signed_up' });
    // the connector claims nothing: no user was created
    const row = await h.db.first("SELECT id FROM users WHERE subject = 'sub-nobody'");
    expect(row).toBeNull();

    await h.db.execute("DELETE FROM memberships WHERE organisation_id = 'org_a'");
    const noOrg = await h.rpc('ping', {}, { token });
    expect(noOrg.status).toBe(403);
    expect(noOrg.body).toMatchObject({ error: 'no_organisation' });
  });
});

describe('MCP connector: disabled people (AC4)', () => {
  it('AC4: a disabled user is refused on the next tool call', async () => {
    const ok = await h.callTool(token, 'whoami');
    expect(ok.isError).toBe(false);
    await h.db.execute("UPDATE users SET disabled_at = now() WHERE subject = 'sub-ann'");
    const res = await h.rpc('tools/call', { name: 'whoami', arguments: {} }, { token });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'disabled' });
    // enabled again: the same token works again
    await h.db.execute("UPDATE users SET disabled_at = NULL WHERE subject = 'sub-ann'");
    expect((await h.rpc('ping', {}, { token })).status).toBe(200);
  });
});

describe('MCP connector: expiry (AC5)', () => {
  it('AC5: an expired token gets the 401 that makes claude.ai sign in again, and a fresh token works', async () => {
    const expired = await h.token('sub-ann', { expiresInSeconds: -300 });
    const res = await h.rpc('tools/call', { name: 'whoami', arguments: {} }, { token: expired });
    expect(res.status).toBe(401);
    const challenge = challengeOf(res.headers);
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(
      'resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"'
    );
    // after the LaimonID prompt (or a refresh) claude.ai presents a new token
    const fresh = await h.token('sub-ann');
    expect((await h.callTool(fresh, 'whoami')).isError).toBe(false);
  });
});

describe('MCP connector: the MCP protocol (AC6)', () => {
  it('AC6: an inspector-style conversation: initialize, initialized, tools/list, tools/call, ping', async () => {
    const init = await h.rpc(
      'initialize',
      { protocolVersion: '2025-03-26', capabilities: {} },
      { token }
    );
    expect(init.body.result).toMatchObject({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
    });

    const notified = await call(h.app, h.env, 'POST', '/mcp', {
      headers: { Authorization: `Bearer ${token}` },
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(notified.status).toBe(202);

    const list = await h.rpc('tools/list', {}, { token });
    const tools = (
      list.body.result as {
        tools: {
          name: string;
          inputSchema: { type: string };
          annotations: { readOnlyHint: boolean };
        }[];
      }
    ).tools;
    expect(tools.map((t) => t.name)).toContain('whoami');
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(typeof tool.annotations.readOnlyHint).toBe('boolean');
    }

    const who = await h.rpc('tools/call', { name: 'whoami', arguments: {} }, { token });
    const result = who.body.result as {
      structuredContent: { user: { name: string } };
      content: { type: string; text: string }[];
    };
    expect(result.structuredContent.user.name).toBe('Ann');
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);

    expect((await h.rpc('ping', {}, { token })).body.result).toEqual({});
  });

  it('AC6: an unknown protocol version is answered with the latest one we speak', async () => {
    const init = await h.rpc('initialize', { protocolVersion: '1999-01-01' }, { token });
    expect(init.body.result).toMatchObject({ protocolVersion: '2025-06-18' });
  });

  it('AC6: unknown methods and tools, bad bodies, batches and GET are answered as the protocol says', async () => {
    expect((await h.rpc('resources/list', {}, { token })).body.error?.code).toBe(-32601);
    expect((await h.rpc('tools/call', { name: 'nope' }, { token })).body.error?.code).toBe(-32602);

    const bad = await call(h.app, h.env, 'POST', '/mcp', {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    expect(bad.status).toBe(400);

    const batch = await call(h.app, h.env, 'POST', '/mcp', {
      headers: { Authorization: `Bearer ${token}` },
      body: [
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'ping' },
      ],
    });
    expect(((await batch.json()) as unknown[]).length).toBe(2);

    const get = await call(h.app, h.env, 'GET', '/mcp', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(get.status).toBe(405);
  });
});

describe('MCP connector: refusals are logged (diagnosis)', () => {
  it('logs why a token was refused, with its issuer and audience, but never the token', async () => {
    const logged = await mcpHarness({ env: { LOG_LEVEL: 'warn' } });
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    try {
      const wrongAudience = await logged.token('sub-ann', { audience: 'someone-else' });
      expect((await logged.rpc('ping', {}, { token: wrongAudience })).status).toBe(401);
      const opaque = 'opaque-access-token-123';
      expect((await logged.rpc('ping', {}, { token: opaque })).status).toBe(401);
      expect((await logged.rpc('ping', {}, { token: null })).status).toBe(401);

      const refusals = lines.filter((line) => line.includes('Claude connector request refused'));
      expect(refusals).toHaveLength(3);
      expect(refusals[0]).toContain('"error":"invalid_token"');
      expect(refusals[0]).toContain('"format":"JWT"');
      expect(refusals[0]).toContain('"aud":"someone-else"');
      expect(refusals[0]).toContain('"reason":');
      expect(refusals[1]).toContain('"format":"not a JWT"');
      expect(refusals[2]).toContain('"error":"no_token"');
      for (const line of lines) {
        expect(line).not.toContain(wrongAudience);
        expect(line).not.toContain(opaque);
      }
    } finally {
      spy.mockRestore();
    }
  });
});
