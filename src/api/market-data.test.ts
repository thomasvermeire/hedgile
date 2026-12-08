import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

describe('/api/market-data', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;

  beforeEach(async () => {
    ctx = await testApp();
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_b',
      orgName: 'B',
      userId: 'u2',
      email: 'b@x.test',
    });
  });

  it('is 401 without a session', async () => {
    expect(
      (await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash')).status
    ).toBe(401);
  });

  it('returns a reference of the own organisation, 404 for an unknown one or another organisation', async () => {
    const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
    const res = await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash', {
      cookie,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reference: {
        id: 'ref_lme_ni_cash',
        metal: 'Nickel',
        name: 'LME Nickel Cash Settlement',
        source: 'LME',
      },
    });
    expect(
      (await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/nope', { cookie })).status
    ).toBe(404);
    const other = await signedInCookie(ctx.env, 'u2', 'org_b');
    expect(
      (
        await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/ref_lme_ni_cash', {
          cookie: other,
        })
      ).status
    ).toBe(404);
  });

  describe('GET /metals/:id/prices', () => {
    const path = '/api/market-data/metals/ref_lme_ni_cash/prices';

    beforeEach(async () => {
      await ctx.db.execute('DELETE FROM prices'); // no seed: these tests bring their own prices
    });

    it('is 401 without a session', async () => {
      expect((await call(ctx.app, ctx.env, 'GET', path)).status).toBe(401);
    });

    it('AC2 lists the prices newest first, in the unit of the reference (USD/t for LME nickel)', async () => {
      await ctx.db.exec(`
        INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
        VALUES ('p1', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-02', 11.5, 'manual', '2026-12-08'),
               ('p2', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-03', 11.25, 'manual', '2026-12-08')`);
      const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
      const res = await call(ctx.app, ctx.env, 'GET', path, { cookie });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        unitLabel: string;
        prices: { date: string; value: string }[];
      };
      expect(body.unitLabel).toBe('USD/t');
      expect(body.prices.map((p) => [p.date, p.value])).toEqual([
        ['2019-01-03', '11250.00'],
        ['2019-01-02', '11500.00'],
      ]);
    });

    it('AC3 returns the source and time of the latest update, with the upload file to link to', async () => {
      await ctx.db.exec(`
        INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size)
        VALUES ('att_q', 'org_hedgile', 'price_upload', 'up1', 'k', 'quotes.csv', 'text/csv', 1);
        INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, file_name, attachment_id, posting_date)
        VALUES ('p1', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-02', 11.5, 'upload', 'quotes.csv', 'att_q', '2026-12-08')`);
      const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
      const body = (await (await call(ctx.app, ctx.env, 'GET', path, { cookie })).json()) as {
        source: { type: string; fileName: string; attachmentId: string; updatedAt: string };
      };
      expect(body.source).toMatchObject({
        type: 'upload',
        fileName: 'quotes.csv',
        attachmentId: 'att_q',
      });
      expect(body.source.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('is 404 for an unknown reference or another organisation', async () => {
      const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
      expect(
        (await call(ctx.app, ctx.env, 'GET', '/api/market-data/metals/nope/prices', { cookie }))
          .status
      ).toBe(404);
      const other = await signedInCookie(ctx.env, 'u2', 'org_b');
      expect((await call(ctx.app, ctx.env, 'GET', path, { cookie: other })).status).toBe(404);
    });

    describe('POST (the entry row)', () => {
      it('AC2 saves a price, which then shows in the page with the next date proposed', async () => {
        const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
        const res = await call(ctx.app, ctx.env, 'POST', path, {
          cookie,
          body: { date: '2019-01-02', value: '11500.25' },
        });
        expect(res.status).toBe(201);
        const { id } = (await res.json()) as { id: string };
        const page = (await (await call(ctx.app, ctx.env, 'GET', path, { cookie })).json()) as {
          prices: { id: string; date: string; value: string }[];
          entry: { nextDate: string };
          source: { type: string };
        };
        expect(page.prices).toMatchObject([{ id, date: '2019-01-02', value: '11500.25' }]);
        expect(page.entry.nextDate).toBe('2019-01-03');
        expect(page.source.type).toBe('manual');
        const why = await call(
          ctx.app,
          ctx.env,
          'GET',
          `/api/provenance?objectType=price&objectId=${id}&field=value`,
          { cookie }
        );
        expect(why.status).toBe(200);
      });

      it('AC2 answers 400 on the field that cannot be accepted, and stores nothing', async () => {
        const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
        const post = (body: unknown) => call(ctx.app, ctx.env, 'POST', path, { cookie, body });
        for (const [body, field] of [
          [{ date: '2019-01-05', value: '11500.25' }, 'date'], // a Saturday
          [{ date: '2019-01-02', value: 'abc' }, 'value'],
          [{ date: '2019-01-02' }, 'value'],
          [{ date: '2019-01-02', value: '1', postingDate: '2999-01-01' }, 'postingDate'],
        ] as const) {
          const res = await post(body);
          expect(res.status).toBe(400);
          expect(Object.keys(((await res.json()) as { issues: object }).issues)).toEqual([field]);
        }
        expect((await post(undefined)).status).toBe(400);
        const page = (await (await call(ctx.app, ctx.env, 'GET', path, { cookie })).json()) as {
          prices: unknown[];
        };
        expect(page.prices).toEqual([]);
      });

      it('is 401 without a session and 404 for another organisation', async () => {
        const body = { date: '2019-01-02', value: '11500.25' };
        expect((await call(ctx.app, ctx.env, 'POST', path, { body })).status).toBe(401);
        const other = await signedInCookie(ctx.env, 'u2', 'org_b');
        expect((await call(ctx.app, ctx.env, 'POST', path, { cookie: other, body })).status).toBe(
          404
        );
        const row = await ctx.db.first('SELECT 1 FROM prices');
        expect(row).toBeNull();
      });
    });
  });
});
