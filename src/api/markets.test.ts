import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

interface Metal {
  id: string;
  symbol: string;
  name: string;
  isBook: boolean;
  references: { id: string; name: string; active: boolean; sourceType: string }[];
}

describe('/api/markets', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;
  let admin: string;
  let user: string;
  const send = (method: string, path: string, body?: unknown, cookie = admin) =>
    call(ctx.app, ctx.env, method, `/api/markets${path}`, { body, cookie });
  const list = async (): Promise<Metal[]> =>
    ((await (await send('GET', '', undefined, user)).json()) as { metals: Metal[] }).metals;

  beforeEach(async () => {
    ctx = await testApp();
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_adm',
      email: 'adm@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_usr',
      email: 'usr@x.test',
      role: 'user',
    });
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_b',
      orgName: 'B',
      userId: 'u_b',
      email: 'b@x.test',
      role: 'admin',
    });
    admin = await signedInCookie(ctx.env, 'u_adm', 'org_hedgile');
    user = await signedInCookie(ctx.env, 'u_usr', 'org_hedgile');
  });

  it('is 401 without a session', async () => {
    expect((await call(ctx.app, ctx.env, 'GET', '/api/markets')).status).toBe(401);
  });

  it('lists the metals with their references for any member, and nothing for another organisation', async () => {
    const body = (await (await send('GET', '', undefined, user)).json()) as {
      metals: Metal[];
      isAdmin: boolean;
    };
    expect(body.isAdmin).toBe(false);
    expect(body.metals.map((m) => [m.symbol, m.isBook])).toEqual([
      ['Co', true],
      ['Ni', true],
    ]);
    const other = await signedInCookie(ctx.env, 'u_b', 'org_b');
    const empty = (await (await send('GET', '', undefined, other)).json()) as { metals: Metal[] };
    expect(empty.metals).toEqual([]);
    expect((await send('GET', '/references/ref_lme_ni_cash', undefined, other)).status).toBe(404);
  });

  it('creates, renames and deletes a market-only metal; duplicates are 400 on the field', async () => {
    const created = await send('POST', '', { symbol: 'zN', name: 'Zinc' });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const dup = await send('POST', '', { symbol: 'NI', name: 'Other' });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'symbol'
    );
    expect((await send('POST', '', { symbol: '', name: 'X' })).status).toBe(400);

    expect((await send('PUT', `/${id}`, { name: 'Zinc (SHG)' })).status).toBe(200);
    expect((await list()).find((m) => m.id === id)?.name).toBe('Zinc (SHG)');
    expect((await send('PUT', '/nope', { name: 'X' })).status).toBe(404);

    expect((await send('DELETE', `/${id}`)).status).toBe(200);
    expect((await list()).some((m) => m.id === id)).toBe(false);
    expect((await send('DELETE', `/${id}`)).status).toBe(404);
  });

  it('refuses to delete a metal in use, with the reasons under "delete"', async () => {
    const res = await send('DELETE', '/mtl_co');
    expect(res.status).toBe(400);
    const { issues } = (await res.json()) as { issues: Record<string, string> };
    expect(issues.delete).toContain('Cobalt cannot be deleted');
    expect(issues.delete).toContain('It is a book metal (Settings > Books).');
  });

  it('adds, reads and edits a reference', async () => {
    const created = await send('POST', '/mtl_ni/references', {
      name: 'Fastmarkets Nickel',
      source: 'Fastmarkets',
      sourceType: 'manual',
      active: true,
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const read = await send('GET', `/references/${id}`, undefined, user);
    expect(
      ((await read.json()) as { reference: { source: string; active: boolean } }).reference
    ).toMatchObject({
      source: 'Fastmarkets',
      active: true,
    });

    expect(
      (
        await send('PUT', `/references/${id}`, {
          name: 'Fastmarkets Nickel',
          source: 'FM',
          sourceType: 'connection',
          active: false,
        })
      ).status
    ).toBe(200);
    expect(
      (await list()).find((m) => m.id === 'mtl_ni')?.references.find((r) => r.id === id)
    ).toMatchObject({
      active: false,
      sourceType: 'connection',
    });

    const dup = await send('POST', '/mtl_ni/references', {
      name: 'lme nickel cash settlement',
      source: 'LME',
      sourceType: 'upload',
    });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'name'
    );
    expect(
      (await send('POST', '/nope/references', { name: 'X', source: 'Y', sourceType: 'manual' }))
        .status
    ).toBe(404);
    expect((await send('GET', '/references/nope', undefined, user)).status).toBe(404);
    expect(
      (await send('POST', '/mtl_ni/references', { name: 'X', source: 'Y', sourceType: 'fax' }))
        .status
    ).toBe(400);
  });

  it('only an admin can change anything', async () => {
    expect((await send('POST', '', { symbol: 'Zn', name: 'Zinc' }, user)).status).toBe(403);
    expect((await send('PUT', '/mtl_ni', { name: 'Nope' }, user)).status).toBe(403);
    expect((await send('DELETE', '/mtl_ni', undefined, user)).status).toBe(403);
    expect(
      (
        await send(
          'POST',
          '/mtl_ni/references',
          { name: 'X', source: 'Y', sourceType: 'manual' },
          user
        )
      ).status
    ).toBe(403);
    expect(
      (
        await send(
          'PUT',
          '/references/ref_lme_ni_cash',
          { name: 'X', source: 'Y', sourceType: 'manual' },
          user
        )
      ).status
    ).toBe(403);
  });
});
