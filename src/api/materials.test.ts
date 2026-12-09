import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

describe('/api/materials', () => {
  let t: Setup;
  let cookie: string;

  beforeEach(async () => {
    t = await testApp();
    await seedOrgWithUser(t.db as TestDb, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    cookie = await signedInCookie(t.env, 'u1', 'org_hedgile');
  });

  it('creates, reads, edits and lists materials', async () => {
    const created = await call(t.app, t.env, 'POST', '/api/materials', {
      cookie,
      body: { code: 'ni-1', name: 'Nickel 1', metal: 'Nickel', payableMetals: ['Ni', 'Co'] },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect(
      (
        await call(t.app, t.env, 'PUT', `/api/materials/${id}`, {
          cookie,
          body: { code: 'NI-1', name: 'Nickel one', metal: 'Nickel', payableMetals: ['Ni', 'Co'] },
        })
      ).status
    ).toBe(200);
    const list = (await (await call(t.app, t.env, 'GET', '/api/materials', { cookie })).json()) as {
      materials: { code: string; name: string }[];
    };
    expect(list.materials).toMatchObject([
      { code: 'NI-1', name: 'Nickel one', payableMetals: ['Ni', 'Co'] },
    ]);
    expect(list.materials[0]).toHaveProperty('createdAt');
    expect((await call(t.app, t.env, 'GET', `/api/materials/${id}`, { cookie })).status).toBe(200);
  });

  it('shows a duplicate code as a field error', async () => {
    const body = { code: 'CU', name: 'Copper', metal: 'Copper' };
    await call(t.app, t.env, 'POST', '/api/materials', { cookie, body });
    const res = await call(t.app, t.env, 'POST', '/api/materials', { cookie, body });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid',
      issues: { code: 'Another material already has this code' },
    });
  });

  it('answers 400 for an unknown metal and 404 for an unknown material', async () => {
    const bad = await call(t.app, t.env, 'POST', '/api/materials', {
      cookie,
      body: { code: 'X', name: 'X', metal: 'Unobtainium' },
    });
    expect(bad.status).toBe(400);
    expect((await call(t.app, t.env, 'GET', '/api/materials/mat_nope', { cookie })).status).toBe(
      404
    );
  });

  it('AC2 serves the TA quality a contract item defaults to', async () => {
    const created = await call(t.app, t.env, 'POST', '/api/materials', {
      cookie,
      body: {
        code: 'M-0001',
        name: 'Intermediate',
        metal: 'Nickel',
        typicalAnalysis: [
          { element: 'Ni', percentage: '40', basis: 'NDW' },
          { element: 'H2O', percentage: '46', basis: 'NWW' },
        ],
      },
    });
    const { id } = (await created.json()) as { id: string };
    const res = await call(t.app, t.env, 'GET', `/api/materials/${id}/default-quality`, { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      stage: { code: 'TA' },
      lines: [
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'H2O', percentage: '46', basis: 'NWW' },
      ],
    });
    expect(
      (await call(t.app, t.env, 'GET', '/api/materials/mat_nope/default-quality', { cookie }))
        .status
    ).toBe(404);
    const list = (await (await call(t.app, t.env, 'GET', '/api/materials', { cookie })).json()) as {
      materials: { typicalAnalysis: unknown[] }[];
    };
    expect(list.materials[0]?.typicalAnalysis).toHaveLength(2);
  });

  it('AC1 refuses a percentage over 100 as a validation error', async () => {
    const res = await call(t.app, t.env, 'POST', '/api/materials', {
      cookie,
      body: {
        code: 'X',
        name: 'X',
        metal: 'Nickel',
        typicalAnalysis: [{ element: 'Ni', percentage: '101', basis: 'NDW' }],
      },
    });
    expect(res.status).toBe(400);
  });
});
