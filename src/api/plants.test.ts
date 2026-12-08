import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

interface PlantJson {
  id: string;
  companyId: string;
  internalNumber: number;
  code: string;
  storageLocations: { id: string; code: string }[];
}

describe('/api/plants', () => {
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

  it('AC1: one plant with one storage location exists for Hedgile Limited', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/plants?companyId=co_hedgile_limited', {
      cookie,
    });
    expect(res.status).toBe(200);
    const { plants } = (await res.json()) as { plants: PlantJson[] };
    expect(plants).toHaveLength(1);
    expect(plants[0]).toMatchObject({ companyId: 'co_hedgile_limited', internalNumber: 1 });
    expect(plants[0]?.storageLocations).toHaveLength(1);
  });

  it('AC2: goods receipts can select the storage location', async () => {
    const res = await call(t.app, t.env, 'GET', '/api/plants/storage-location-options', {
      cookie,
    });
    const { options } = (await res.json()) as {
      options: { id: string; label: string; plantId: string; companyId: string }[];
    };
    expect(options).toEqual([
      {
        id: 'sloc_hedgile_hk_main',
        label: 'HK01 / MAIN · Main storage location',
        plantId: 'plt_hedgile_hk',
        companyId: 'co_hedgile_limited',
      },
    ]);
  });

  it('adds a plant (next internal number) and a storage location, and edits them', async () => {
    const created = await call(t.app, t.env, 'POST', '/api/plants', {
      cookie,
      body: { companyId: 'co_hedgile_limited', code: 'sg1', description: 'Singapore', address: '' },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const loc = await call(t.app, t.env, 'POST', `/api/plants/${id}/storage-locations`, {
      cookie,
      body: { code: 'bay-1', description: 'Bay one' },
    });
    expect(loc.status).toBe(201);
    const { id: locId } = (await loc.json()) as { id: string };
    expect(
      (
        await call(t.app, t.env, 'PUT', `/api/plants/${id}`, {
          cookie,
          body: { code: 'SG1', description: 'Singapore plant' },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await call(t.app, t.env, 'PUT', `/api/plants/storage-locations/${locId}`, {
          cookie,
          body: { code: 'BAY-2', description: 'Bay two' },
        })
      ).status
    ).toBe(200);
    const plant = (await (
      await call(t.app, t.env, 'GET', `/api/plants/${id}`, { cookie })
    ).json()) as PlantJson;
    expect(plant).toMatchObject({ code: 'SG1', internalNumber: 2 });
    expect(plant.storageLocations).toMatchObject([{ code: 'BAY-2' }]);
  });

  it('shows duplicate codes as field errors and rejects bad input', async () => {
    const dup = await call(t.app, t.env, 'POST', '/api/plants', {
      cookie,
      body: { companyId: 'co_hedgile_limited', code: 'HK01', description: 'Again' },
    });
    expect(dup.status).toBe(400);
    expect(await dup.json()).toEqual({
      error: 'invalid',
      issues: { code: 'Another plant already has this code' },
    });
    const dupLoc = await call(
      t.app,
      t.env,
      'POST',
      '/api/plants/plt_hedgile_hk/storage-locations',
      {
        cookie,
        body: { code: 'MAIN', description: 'Again' },
      }
    );
    expect(dupLoc.status).toBe(400);
    const bad = await call(t.app, t.env, 'POST', '/api/plants', {
      cookie,
      body: { companyId: 'co_hedgile_limited', code: '', description: '' },
    });
    expect(bad.status).toBe(400);
    const noCompany = await call(t.app, t.env, 'POST', '/api/plants', {
      cookie,
      body: { companyId: 'co_nope', code: 'X1', description: 'X' },
    });
    expect(noCompany.status).toBe(400);
  });

  it('answers 404 for unknown plants and storage locations', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/plants/plt_nope', { cookie })).status).toBe(404);
    expect(
      (
        await call(t.app, t.env, 'PUT', '/api/plants/plt_nope', {
          cookie,
          body: { code: 'A', description: 'A' },
        })
      ).status
    ).toBe(404);
    expect(
      (
        await call(t.app, t.env, 'POST', '/api/plants/plt_nope/storage-locations', {
          cookie,
          body: { code: 'A', description: 'A' },
        })
      ).status
    ).toBe(404);
    expect(
      (
        await call(t.app, t.env, 'PUT', '/api/plants/storage-locations/sloc_nope', {
          cookie,
          body: { code: 'A', description: 'A' },
        })
      ).status
    ).toBe(404);
  });
});
