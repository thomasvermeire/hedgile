import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

describe('/api/partners', () => {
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

  it('AC1 creates, lists by role, reads and edits partners', async () => {
    const created = await call(t.app, t.env, 'POST', '/api/partners', {
      cookie,
      body: { role: 'vendor', name: 'Glencore International AG', city: 'Baar', country: 'ch' },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    await call(t.app, t.env, 'POST', '/api/partners', {
      cookie,
      body: {
        role: 'customer',
        name: 'Traxys Far East Limited',
        contactPerson: 'Nicholas Nickelby',
      },
    });
    const vendors = (await (
      await call(t.app, t.env, 'GET', '/api/partners?role=vendor', { cookie })
    ).json()) as { partners: { number: string; country: string }[] };
    expect(vendors.partners).toMatchObject([{ number: 'V000001', country: 'CH' }]);
    const all = (await (await call(t.app, t.env, 'GET', '/api/partners', { cookie })).json()) as {
      partners: unknown[];
    };
    expect(all.partners).toHaveLength(2);
    expect(
      (
        await call(t.app, t.env, 'PUT', `/api/partners/${id}`, {
          cookie,
          body: { name: 'Glencore International AG', addressLine1: 'Baarermattstrasse 3' },
        })
      ).status
    ).toBe(200);
    const read = await call(t.app, t.env, 'GET', `/api/partners/${id}`, { cookie });
    expect(await read.json()).toMatchObject({
      addressLine1: 'Baarermattstrasse 3',
      role: 'vendor',
    });
  });

  it('AC1 answers 400 for a bad role or name and 404 for an unknown partner', async () => {
    const badRole = await call(t.app, t.env, 'POST', '/api/partners', {
      cookie,
      body: { role: 'carrier', name: 'X' },
    });
    expect(badRole.status).toBe(400);
    const noName = await call(t.app, t.env, 'POST', '/api/partners', {
      cookie,
      body: { role: 'vendor', name: '' },
    });
    expect(noName.status).toBe(400);
    expect((await call(t.app, t.env, 'GET', '/api/partners?role=x', { cookie })).status).toBe(400);
    expect((await call(t.app, t.env, 'GET', '/api/partners/bp_nope', { cookie })).status).toBe(404);
    expect(
      (await call(t.app, t.env, 'PUT', '/api/partners/bp_nope', { cookie, body: { name: 'X' } }))
        .status
    ).toBe(404);
  });
});
