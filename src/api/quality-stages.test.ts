import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

interface Stage {
  id: string;
  code: string;
  status: string;
  sortOrder: number;
}

describe('/api/quality-stages', () => {
  let t: TestApp;
  let admin: string;
  let user: string;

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
    });
    admin = await signedInCookie(t.env, 'u_a', 'org_hedgile');
    user = await signedInCookie(t.env, 'u_b', 'org_hedgile');
  });

  async function stages(cookie = admin): Promise<Stage[]> {
    const res = await call(t.app, t.env, 'GET', '/api/quality-stages', { cookie });
    return ((await res.json()) as { stages: Stage[] }).stages;
  }

  it('is 401 without a session', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/quality-stages')).status).toBe(401);
  });

  it('lists the seeded stages in order with isAdmin', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/quality-stages', { cookie: user });
    const body = (await res.json()) as { stages: Stage[]; isAdmin: boolean };
    expect(body.isAdmin).toBe(false);
    expect(body.stages.map((s) => s.code)).toEqual([
      'TA',
      'CA',
      'PA',
      'LA',
      'EX',
      'VA',
      'UA',
      'FA',
      'IS',
    ]);
  });

  it('adds a stage (starts active), refuses a duplicate code with 400, users get 403', async () => {
    const add = (cookie: string, code: string) =>
      call(t.app, t.env, 'POST', '/api/quality-stages', {
        cookie,
        body: { code, name: 'Zed', description: '', sortOrder: '' },
      });
    expect((await add(admin, 'zz')).status).toBe(201);
    expect((await stages()).find((s) => s.code === 'ZZ')?.status).toBe('active');
    const dup = await add(admin, 'TA');
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { issues: Record<string, string> }).issues.code).toBeTruthy();
    expect((await add(admin, 'T1')).status).toBe(400);
    expect((await add(user, 'YY')).status).toBe(403);
  });

  it('edits a stage, 404 for an unknown id', async () => {
    const la = (await stages()).find((s) => s.code === 'LA');
    const edit = await call(t.app, t.env, 'PUT', `/api/quality-stages/${la?.id}`, {
      cookie: admin,
      body: { name: 'Laboratory', sortOrder: 20 },
    });
    expect(edit.status).toBe(200);
    expect((await stages()).at(-1)?.code).toBe('LA');
    expect(
      (
        await call(t.app, t.env, 'PUT', '/api/quality-stages/qs_nope', {
          cookie: admin,
          body: { name: 'X' },
        })
      ).status
    ).toBe(404);
  });

  it('activates and deactivates unlocked stages; a locked stage answers 400', async () => {
    const all = await stages();
    const pa = all.find((s) => s.code === 'PA');
    const la = all.find((s) => s.code === 'LA');
    const set = (id: string | undefined, active: boolean, cookie = admin) =>
      call(t.app, t.env, 'PUT', `/api/quality-stages/${id}/active`, { cookie, body: { active } });
    expect((await set(pa?.id, false)).status).toBe(200);
    expect((await stages()).find((s) => s.code === 'PA')?.status).toBe('inactive');
    const locked = await set(la?.id, true);
    expect(locked.status).toBe(400);
    expect(
      ((await locked.json()) as { issues: Record<string, string> }).issues.status
    ).toBeTruthy();
    expect((await set('qs_nope', true)).status).toBe(404);
    expect((await set(pa?.id, true, user)).status).toBe(403);
  });
});
