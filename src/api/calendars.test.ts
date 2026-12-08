import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

const LME = 'ref_lme_ni_cash';
const MB = 'ref_mb_co_mbll';

interface Calendar {
  referenceId: string;
  weekdays: number[];
  holidays: string[];
}

describe('/api/calendars', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;
  let admin: string;
  let user: string;
  const send = (method: string, path: string, body?: unknown, cookie = admin) =>
    call(ctx.app, ctx.env, method, `/api/calendars${path}`, { body, cookie });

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
    expect((await call(ctx.app, ctx.env, 'GET', '/api/calendars')).status).toBe(401);
  });

  it('lists the seeded calendars; another organisation sees none and cannot read or edit them', async () => {
    const body = (await (await send('GET', '', undefined, user)).json()) as {
      calendars: Calendar[];
      isAdmin: boolean;
    };
    expect(body.isAdmin).toBe(false);
    expect(body.calendars.find((c) => c.referenceId === LME)?.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(body.calendars.find((c) => c.referenceId === MB)?.holidays).toEqual([
      '2018-12-26',
      '2019-04-19',
    ]);

    const other = await signedInCookie(ctx.env, 'u_b', 'org_b');
    const theirs = (await (await send('GET', '', undefined, other)).json()) as {
      calendars: Calendar[];
    };
    expect(theirs.calendars).toEqual([]);
    expect((await send('GET', `/${LME}`, undefined, other)).status).toBe(404);
    expect((await send('PUT', `/${LME}/weekdays`, { weekdays: [1] }, other)).status).toBe(404);
  });

  it('counts the publication days between two dates (the seeded acceptance numbers)', async () => {
    const count = async (query: string) =>
      (
        (await (await send('GET', `/count${query}`, undefined, user)).json()) as {
          counts: { referenceId: string; days: number }[];
        }
      ).counts;
    const days = (counts: { referenceId: string; days: number }[], id: string) =>
      counts.find((c) => c.referenceId === id)?.days;

    const december = await count('?from=2018-12-03&to=2018-12-14');
    expect(days(december, LME)).toBe(10);
    expect(days(december, MB)).toBe(4);
    expect(days(await count('?from=2019-01-01&to=2019-01-31'), LME)).toBe(22);
    expect(days(await count(`?from=2019-04-01&to=2019-04-30&referenceId=${MB}`), MB)).toBe(7);
  });

  it('answers a bad range with 400 on the field, and an unknown reference with 404', async () => {
    const reversed = await send('GET', '/count?from=2019-02-01&to=2019-01-01', undefined, user);
    expect(reversed.status).toBe(400);
    expect(((await reversed.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'to'
    );
    expect(
      (await send('GET', '/count?from=2019-02-30&to=2019-03-01', undefined, user)).status
    ).toBe(400);
    expect((await send('GET', '/count?from=2019-01-01', undefined, user)).status).toBe(400);
    expect(
      (await send('GET', '/count?from=2019-01-01&to=2019-01-31&referenceId=nope', undefined, user))
        .status
    ).toBe(404);
  });

  it('an admin changes the weekdays; invalid ones are 400', async () => {
    expect((await send('PUT', `/${MB}/weekdays`, { weekdays: [5, 1, 1] })).status).toBe(200);
    const calendar = (await (await send('GET', `/${MB}`, undefined, user)).json()) as {
      calendar: Calendar;
    };
    expect(calendar.calendar.weekdays).toEqual([1, 5]);
    expect((await send('PUT', `/${MB}/weekdays`, { weekdays: [] })).status).toBe(400);
    expect((await send('PUT', `/${MB}/weekdays`, { weekdays: [8] })).status).toBe(400);
    expect((await send('PUT', '/nope/weekdays', { weekdays: [1] })).status).toBe(404);
  });

  it('adds and removes holidays; a duplicate date is 400 on date', async () => {
    expect(
      (await send('POST', `/${LME}/holidays`, { date: '2019-01-02', name: 'Bonus' })).status
    ).toBe(201);
    expect(
      (await send('POST', `/${LME}/holidays`, { date: '2019-01-03', name: null })).status
    ).toBe(201);
    const dup = await send('POST', `/${LME}/holidays`, { date: '2019-01-01' });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { issues: Record<string, string> }).issues).toHaveProperty(
      'date'
    );
    expect((await send('POST', `/${LME}/holidays`, { date: '2019-02-30' })).status).toBe(400);

    const count = (await (
      await send('GET', `/count?from=2019-01-01&to=2019-01-31&referenceId=${LME}`, undefined, user)
    ).json()) as {
      counts: { days: number }[];
    };
    expect(count.counts[0]?.days).toBe(20);

    expect((await send('DELETE', `/${LME}/holidays/2019-01-02`)).status).toBe(200);
    expect((await send('DELETE', `/${LME}/holidays/2019-01-02`)).status).toBe(404);
  });

  it('only an admin can edit', async () => {
    expect((await send('PUT', `/${MB}/weekdays`, { weekdays: [1] }, user)).status).toBe(403);
    expect((await send('POST', `/${MB}/holidays`, { date: '2019-06-01' }, user)).status).toBe(403);
    expect((await send('DELETE', `/${MB}/holidays/2019-04-19`, undefined, user)).status).toBe(403);
  });
});
