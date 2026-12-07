import { beforeEach, describe, expect, it } from 'vitest';
import { provenanceStatement } from '../provenance/provenance.server';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';

const QUERY = '?objectType=line&objectId=l1&field=amount';

function tenantFor(db: TestDb, organisationId: string, userId: string): Tenant {
  return {
    db,
    organisationId,
    organisationName: organisationId,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role: 'user',
  };
}

describe('GET /api/provenance', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;

  beforeEach(async () => {
    ctx = await testApp();
    await seedOrgWithUser(ctx.db, {
      orgId: 'org_a',
      orgName: 'A',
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
    expect((await call(ctx.app, ctx.env, 'GET', `/api/provenance${QUERY}`)).status).toBe(401);
  });

  it('is 400 for a bad query, 404 when nothing is recorded, 200 with the entry', async () => {
    const cookie = await signedInCookie(ctx.env, 'u1', 'org_a');
    const get = (q: string) => call(ctx.app, ctx.env, 'GET', `/api/provenance${q}`, { cookie });

    expect((await get('?objectType=line')).status).toBe(400);
    expect((await get(QUERY)).status).toBe(404);

    const stmt = provenanceStatement(tenantFor(ctx.db, 'org_a', 'u1'), {
      objectType: 'line',
      objectId: 'l1',
      field: 'amount',
      value: 61500,
      trigger: 'quantity',
      mode: 'automatic',
      formula: 'price × quantity',
      inputs: [
        { name: 'price', value: 12300 },
        { name: 'quantity', value: 5 },
      ],
    });
    await ctx.db.batch([stmt]);
    const res = await get(QUERY);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      latest: { value: string; userEmail: string };
      history: [];
    };
    expect(body.latest).toMatchObject({ value: '61500', userEmail: 'a@x.test' });
    expect(body.history).toEqual([]);
  });

  it("is 404 for another organisation's value", async () => {
    await ctx.db.batch([
      provenanceStatement(tenantFor(ctx.db, 'org_a', 'u1'), {
        objectType: 'line',
        objectId: 'l1',
        field: 'amount',
        value: 1,
        trigger: 'manual',
        mode: 'manual',
      }),
    ]);
    const cookie = await signedInCookie(ctx.env, 'u2', 'org_b');
    expect(
      (await call(ctx.app, ctx.env, 'GET', `/api/provenance${QUERY}`, { cookie })).status
    ).toBe(404);
  });
});
