import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

describe('/api/settings', () => {
  let t: TestApp;
  let adminCookie: string;
  let userCookie: string;

  beforeEach(async () => {
    t = await testApp();
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_a',
      email: 'a@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_b',
      email: 'b@x.test',
      role: 'user',
    });
    adminCookie = await signedInCookie(t.env, 'u_a', 'org_hedgile');
    userCookie = await signedInCookie(t.env, 'u_b', 'org_hedgile');
  });

  it('is 401 without a session', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/settings')).status).toBe(401);
  });

  it('GET returns the organisation, test mode and members', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/settings', { cookie: userCookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      organisation: { name: string; baseCurrency: string };
      testMode: boolean;
      members: { email: string; invited: boolean }[];
      isAdmin: boolean;
    };
    expect(body.organisation.baseCurrency).toBe('USD');
    expect(body.testMode).toBe(false);
    expect(body.isAdmin).toBe(false);
    expect(body.members.map((m) => m.email)).toEqual(['a@x.test', 'b@x.test']);
  });

  it('PUT /organisation: admin saves, bad input is 400 with issues, user is 403', async () => {
    const put = (cookie: string, body: unknown) =>
      call(t.app, t.env, 'PUT', '/api/settings/organisation', { cookie, body });
    expect((await put(adminCookie, { name: 'Hedgile Ltd', baseCurrency: 'eur' })).status).toBe(200);
    const bad = await put(adminCookie, { name: '', baseCurrency: 'EURO' });
    expect(bad.status).toBe(400);
    const json = (await bad.json()) as { error: string; issues: Record<string, string> };
    expect(json.error).toBe('invalid');
    expect(Object.keys(json.issues).sort()).toEqual(['baseCurrency', 'name']);
    expect((await put(userCookie, { name: 'X', baseCurrency: 'USD' })).status).toBe(403);
    const after = await call(t.app, t.env, 'GET', '/api/settings', { cookie: adminCookie });
    expect(((await after.json()) as { organisation: { name: string } }).organisation.name).toBe(
      'Hedgile Ltd'
    );
  });

  it('PUT /test-mode switches test mode for admins only', async () => {
    const put = (cookie: string) =>
      call(t.app, t.env, 'PUT', '/api/settings/test-mode', { cookie, body: { testMode: true } });
    expect((await put(userCookie)).status).toBe(403);
    expect((await put(adminCookie)).status).toBe(200);
    const res = await call(t.app, t.env, 'GET', '/api/settings', { cookie: adminCookie });
    expect(((await res.json()) as { testMode: boolean }).testMode).toBe(true);
  });

  it('invites, changes the role of and removes a member', async () => {
    const invite = await call(t.app, t.env, 'POST', '/api/settings/members', {
      cookie: adminCookie,
      body: { email: 'New@x.test', role: 'user' },
    });
    expect(invite.status).toBe(201);
    const { id } = (await invite.json()) as { id: string };

    const dup = await call(t.app, t.env, 'POST', '/api/settings/members', {
      cookie: adminCookie,
      body: { email: 'new@x.test', role: 'admin' },
    });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { issues: Record<string, string> }).issues.email).toBeTruthy();

    expect(
      (
        await call(t.app, t.env, 'PATCH', `/api/settings/members/${id}`, {
          cookie: adminCookie,
          body: { role: 'admin' },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call(t.app, t.env, 'PATCH', '/api/settings/members/mem_nope', {
          cookie: adminCookie,
          body: { role: 'admin' },
        })
      ).status
    ).toBe(404);

    const list = await call(t.app, t.env, 'GET', '/api/settings', { cookie: adminCookie });
    const members = (
      (await list.json()) as { members: { id: string; role: string; invited: boolean }[] }
    ).members;
    expect(members.find((m) => m.id === id)).toMatchObject({ role: 'admin', invited: true });

    expect(
      (await call(t.app, t.env, 'DELETE', `/api/settings/members/${id}`, { cookie: adminCookie }))
        .status
    ).toBe(200);
    expect(
      (await call(t.app, t.env, 'DELETE', `/api/settings/members/${id}`, { cookie: adminCookie }))
        .status
    ).toBe(404);
  });

  it('refuses to demote or remove the last admin, and members cannot manage', async () => {
    const demote = await call(t.app, t.env, 'PATCH', '/api/settings/members/mem_u_a', {
      cookie: adminCookie,
      body: { role: 'user' },
    });
    expect(demote.status).toBe(400);
    expect(((await demote.json()) as { issues: Record<string, string> }).issues.role).toMatch(
      /at least one admin/
    );
    const remove = await call(t.app, t.env, 'DELETE', '/api/settings/members/mem_u_a', {
      cookie: adminCookie,
    });
    expect(remove.status).toBe(400);
    expect(
      (
        await call(t.app, t.env, 'POST', '/api/settings/members', {
          cookie: userCookie,
          body: { email: 'c@x.test', role: 'user' },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await call(t.app, t.env, 'PATCH', '/api/settings/members', {
          cookie: adminCookie,
          body: {},
        })
      ).status
    ).toBe(404);
  });
});
