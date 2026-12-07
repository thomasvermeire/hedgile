import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

const NOW = new Date('2026-11-21T10:00:00Z');

interface Metal {
  id: string;
  symbol: string;
  periods: { id: string; status: string; validFrom: string; validTo: string | null }[];
}

describe('/api/books', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;
  let admin: string;
  let user: string;
  const get = (cookie?: string) => call(ctx.app, ctx.env, 'GET', '/api/books', { cookie });
  const send = (method: string, path: string, body: unknown, cookie = admin) =>
    call(ctx.app, ctx.env, method, `/api/books${path}`, { body, cookie });

  async function metals(): Promise<Metal[]> {
    return ((await (await get(admin)).json()) as { metals: Metal[] }).metals;
  }

  beforeEach(async () => {
    ctx = await testApp({ now: () => NOW });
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
    expect((await get()).status).toBe(401);
  });

  it('lists the seeded book metals with today and the admin flag', async () => {
    const body = (await (await get(user)).json()) as {
      metals: (Metal & { activeToday: boolean })[];
      today: string;
      isAdmin: boolean;
    };
    expect(body.today).toBe('2026-11-21');
    expect(body.isAdmin).toBe(false);
    expect(body.metals.map((m) => [m.symbol, m.activeToday])).toEqual([
      ['Co', true],
      ['Ni', true],
    ]);
  });

  it('an organisation sees none of the metals of another', async () => {
    const other = await signedInCookie(ctx.env, 'u_b', 'org_b');
    const body = (await (await get(other)).json()) as { metals: Metal[] };
    expect(body.metals).toEqual([]);
    const ni = (await metals()).find((m) => m.symbol === 'Ni');
    expect(
      (await send('PUT', `/${ni?.id}/units`, { baseUom: 'mt', baseCurrency: 'EUR' }, other)).status
    ).toBe(404);
  });

  it('activates a metal, refuses a non-metal with 400 on symbol, and is admin only', async () => {
    const created = await send('POST', '/activate', { symbol: 'Cu' });
    expect(created.status).toBe(201);
    expect((await metals()).map((m) => m.symbol)).toContain('Cu');

    const bad = await send('POST', '/activate', { symbol: 'O' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: 'invalid',
      issues: { symbol: 'Oxygen is not a metal' },
    });

    expect((await send('POST', '/activate', { symbol: 'Zn' }, user)).status).toBe(403);
  });

  it('changes the base units, validated against the standard lists', async () => {
    const ni = (await metals()).find((m) => m.symbol === 'Ni');
    expect(
      (await send('PUT', `/${ni?.id}/units`, { baseUom: 'mt', baseCurrency: 'EUR' })).status
    ).toBe(200);
    const res = await send('PUT', `/${ni?.id}/units`, { baseUom: 'stone', baseCurrency: 'EUR' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'baseUom'
    );
    expect((await send('PUT', '/nope/units', { baseUom: 'mt', baseCurrency: 'EUR' })).status).toBe(
      404
    );
    expect(
      (await send('PUT', `/${ni?.id}/units`, { baseUom: 'mt', baseCurrency: 'EUR' }, user)).status
    ).toBe(403);
  });

  it('adds and changes periods, keeping the overlap and past-period rules', async () => {
    const ni = (await metals()).find((m) => m.symbol === 'Ni');
    const periodId = ni?.periods[0]?.id ?? '';

    const overlap = await send('POST', `/${ni?.id}/periods`, {
      status: 'active',
      validFrom: '2026-11-21',
      validTo: null,
    });
    expect(overlap.status).toBe(400);
    expect(((await overlap.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'validFrom'
    );

    expect(
      (
        await send('PUT', `/periods/${periodId}`, {
          status: 'active',
          validFrom: '2018-12-01',
          validTo: '2026-06-30',
        })
      ).status
    ).toBe(200);
    const past = await send('PUT', `/periods/${periodId}`, {
      status: 'inactive',
      validFrom: '2018-12-01',
      validTo: '2026-06-30',
    });
    expect(past.status).toBe(400);
    expect(((await past.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'status'
    );

    const added = await send('POST', `/${ni?.id}/periods`, {
      status: 'inactive',
      validFrom: '2026-07-01',
      validTo: null,
    });
    expect(added.status).toBe(201);
    expect((await metals()).find((m) => m.symbol === 'Ni')?.periods).toHaveLength(2);

    expect(
      (
        await send('PUT', '/periods/nope', {
          status: 'active',
          validFrom: '2020-01-01',
          validTo: null,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send(
          'PUT',
          `/periods/${periodId}`,
          { status: 'active', validFrom: '2018-12-01', validTo: null },
          user
        )
      ).status
    ).toBe(403);
  });

  it('GET /:id returns one book metal or 404', async () => {
    const ni = (await metals()).find((m) => m.symbol === 'Ni');
    const res = await call(ctx.app, ctx.env, 'GET', `/api/books/${ni?.id}`, { cookie: user });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { metal: Metal }).metal.symbol).toBe('Ni');
    expect((await call(ctx.app, ctx.env, 'GET', '/api/books/nope', { cookie: user })).status).toBe(
      404
    );
  });
});
