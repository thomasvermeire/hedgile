import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

describe('/api/companies', () => {
  let t: Setup;
  let cookie: string;

  beforeEach(async () => {
    t = await testApp();
    await seedOrgWithUser(t.db as TestDb, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    cookie = await signedInCookie(t.env, 'u1', 'org_hedgile');
  });

  it('needs a signed-in user', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/companies')).status).toBe(401);
  });

  it('creates, reads, edits and lists a company', async () => {
    const created = await call(t.app, t.env, 'POST', '/api/companies', {
      cookie,
      body: { name: 'Acme BV', country: 'nl', contactEmail: 'x@acme.test' },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const one = await call(t.app, t.env, 'GET', `/api/companies/${id}`, { cookie });
    expect(await one.json()).toMatchObject({ name: 'Acme BV', country: 'NL' });

    const put = await call(t.app, t.env, 'PUT', `/api/companies/${id}`, {
      cookie,
      body: { name: 'Acme Holding', country: 'NL' },
    });
    expect(put.status).toBe(200);

    const list = (await (await call(t.app, t.env, 'GET', '/api/companies', { cookie })).json()) as {
      companies: { name: string }[];
      attachments: unknown[];
    };
    expect(list.companies.map((c) => c.name)).toContain('Acme Holding');
    expect(list.companies.every((c) => 'createdAt' in c)).toBe(true);
    expect(list.attachments).toEqual([]);
  });

  it('answers 400 with field issues for bad input', async () => {
    const res = await call(t.app, t.env, 'POST', '/api/companies', {
      cookie,
      body: { name: '', country: 'Netherlands', contactEmail: 'nope' },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: Record<string, string> };
    expect(body.error).toBe('invalid');
    expect(Object.keys(body.issues).sort()).toEqual(['contactEmail', 'country', 'name']);
  });

  it('answers 404 for an unknown company', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/companies/co_nope', { cookie })).status).toBe(
      404
    );
    const put = await call(t.app, t.env, 'PUT', '/api/companies/co_nope', {
      cookie,
      body: { name: 'X' },
    });
    expect(put.status).toBe(404);
  });
});
