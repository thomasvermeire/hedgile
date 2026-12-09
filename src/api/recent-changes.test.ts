import { beforeEach, describe, expect, it } from 'vitest';
import type { RecentChange } from '../access/changes';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

describe('Settings > Recent changes', () => {
  let t: TestApp;
  let anna: string;
  let bob: string;
  let rival: string;
  let tick = 0;

  beforeEach(async () => {
    tick = 0;
    t = await testApp({ now: () => new Date(Date.UTC(2026, 11, 8, 10, tick++ * 10)) });
    const people = [
      ['org_hedgile', 'Hedgile', 'u_anna', 'anna@x.test', 'admin'],
      ['org_hedgile', 'Hedgile', 'u_bob', 'bob@x.test', 'user'],
      ['org_rival', 'Rival', 'u_r1', 'r1@y.test', 'admin'],
    ] as const;
    for (const [orgId, orgName, userId, email, role] of people) {
      await seedOrgWithUser(t.db, { orgId, orgName, userId, email, role });
    }
    await t.db.execute("UPDATE users SET name = 'Anna' WHERE id = 'u_anna'");
    anna = await signedInCookie(t.env, 'u_anna', 'org_hedgile');
    bob = await signedInCookie(t.env, 'u_bob', 'org_hedgile');
    rival = await signedInCookie(t.env, 'u_r1', 'org_rival');
  });

  const send = (cookie: string, method: string, path: string, body?: unknown) =>
    call(t.app, t.env, method, path, { cookie, ...(body ? { body } : {}) });
  const changes = async (cookie: string) =>
    (
      (await (await send(cookie, 'GET', '/api/recent-changes')).json()) as {
        changes: RecentChange[];
      }
    ).changes;

  it('AC1: every role and access change appears with who, when, before and after', async () => {
    await send(anna, 'PATCH', '/api/access/mem_u_bob/role', { role: 'admin' });
    await send(anna, 'PATCH', '/api/access/mem_u_bob/role', { role: 'user' });
    await send(anna, 'POST', '/api/access/mem_u_bob/disable');
    await send(anna, 'POST', '/api/access/mem_u_bob/enable');
    await send(anna, 'POST', '/api/settings/members', { email: 'carol@x.test', role: 'user' });
    const list = await changes(anna);
    // newest first
    expect(list.map((c) => [c.action, c.before, c.after])).toEqual([
      ['membership.invited', null, 'Invited as Member'],
      ['user.enabled', 'Disabled', 'Enabled'],
      ['user.disabled', 'Enabled', 'Disabled'],
      ['membership.role_changed', 'Admin', 'Member'],
      ['membership.role_changed', 'Member', 'Admin'],
    ]);
    const promotion = list[4];
    expect(promotion).toMatchObject({
      kind: 'access',
      subject: 'Role of bob@x.test',
      who: 'Anna',
    });
    expect(Date.parse(promotion?.at ?? '')).not.toBeNaN();
    // when: the order of the times follows the order of the changes
    expect(list.map((c) => c.at)).toEqual([...list.map((c) => c.at)].sort().reverse());
  });

  it('AC1: admin-only setting changes are listed too (tolerance, test mode, organisation)', async () => {
    await send(anna, 'PUT', '/api/parameters/three_way_match_tolerance_pct', { value: 7 });
    await send(anna, 'PUT', '/api/settings/test-mode', { testMode: true });
    await send(anna, 'PUT', '/api/settings/organisation', {
      name: 'Hedgile Ltd',
      baseCurrency: 'EUR',
    });
    const list = await changes(anna);
    const by = (action: string) => list.find((c) => c.action === action);
    expect(by('parameter.changed')).toMatchObject({
      kind: 'setting',
      before: '5',
      after: '7',
      who: 'Anna',
    });
    expect(by('parameter.changed')?.subject).not.toBe('parameter.changed');
    expect(by('organisation.test_mode_changed')).toMatchObject({
      subject: 'Test mode',
      before: 'Off',
      after: 'On',
    });
    expect(by('organisation.updated')).toMatchObject({ after: 'Hedgile Ltd (EUR)' });
    expect(by('organisation.updated')?.before).toMatch(/\(USD\)$/);
  });

  it("AC1: the list shows only the organisation's own changes, and only to admins", async () => {
    expect((await send(bob, 'GET', '/api/recent-changes')).status).toBe(403);
    await send(rival, 'PUT', '/api/settings/test-mode', { testMode: true });
    await send(anna, 'POST', '/api/access/mem_u_bob/disable');
    expect((await changes(rival)).map((c) => c.action)).toEqual(['organisation.test_mode_changed']);
    expect((await changes(anna)).map((c) => c.action)).toEqual(['user.disabled']);
    expect((await call(t.app, t.env, 'GET', '/api/recent-changes')).status).toBe(401);
  });

  it('AC2: the API only reads the log: no route edits, shortens or deletes it', async () => {
    // `ALL` entries are the admin-only middleware (`use('*')`), not handlers
    const routes = t.app.routes.filter(
      (r) => /recent-changes|audit/.test(r.path) && r.method !== 'ALL'
    );
    expect(routes.length).toBeGreaterThan(0);
    expect([...new Set(routes.map((r) => r.method))]).toEqual(['GET']);
    await send(anna, 'POST', '/api/access/mem_u_bob/disable');
    const before = await t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM audit_log');
    for (const method of ['PUT', 'PATCH', 'DELETE', 'POST']) {
      for (const path of ['/api/recent-changes', '/api/recent-changes/1', '/api/audit-log']) {
        const res = await send(anna, method, path, {});
        expect([404, 405]).toContain(res.status);
      }
    }
    const after = await t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM audit_log');
    expect(after?.n).toBe(before?.n);
  });

  it('AC2: the database refuses to update, delete or truncate audit_log, even with direct access', async () => {
    await send(anna, 'POST', '/api/access/mem_u_bob/disable');
    const before = await t.db.query<{ id: string; action: string }>(
      'SELECT id, action FROM audit_log ORDER BY seq'
    );
    expect(before.length).toBeGreaterThan(0);
    await expect(t.db.execute("UPDATE audit_log SET action = 'x'")).rejects.toThrow(/append-only/);
    await expect(t.db.execute('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
    await expect(t.db.execute('TRUNCATE audit_log')).rejects.toThrow(/append-only/);
    expect(await t.db.query('SELECT id, action FROM audit_log ORDER BY seq')).toEqual(before);
    // adding is still fine
    await send(anna, 'POST', '/api/access/mem_u_bob/enable');
    expect((await changes(anna))[0]?.action).toBe('user.enabled');
  });

  it('AC1 a demo reset appears as "Demo data reset" with who and when', async () => {
    const res = await send(anna, 'POST', '/api/settings/reset-demo', {});
    expect(res.status).toBe(200);
    const reset = (await changes(anna)).find((c) => c.action === 'demo.reset');
    expect(reset).toMatchObject({
      kind: 'setting',
      subject: 'Demo data reset',
      before: null,
      after: 'Back to the demo start state',
      who: 'Anna',
    });
    expect(Date.parse(reset?.at ?? '')).not.toBeNaN();
  });
});
