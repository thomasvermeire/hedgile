import { describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

async function setup() {
  const ctx = await testApp({ env: { ANTHROPIC_API_KEY: undefined } });
  await seedOrgWithUser(ctx.db, {
    orgId: 'org_a',
    orgName: 'A',
    userId: 'u1',
    email: 'a@x.test',
    role: 'user',
  });
  await seedOrgWithUser(ctx.db, {
    orgId: 'org_b',
    orgName: 'B',
    userId: 'u2',
    email: 'b@x.test',
    role: 'admin',
  });
  const cookieA = await signedInCookie(ctx.env, 'u1', 'org_a');
  const cookieB = await signedInCookie(ctx.env, 'u2', 'org_b');
  return { ...ctx, cookieA, cookieB };
}

async function uploaded(x: Awaited<ReturnType<typeof setup>>): Promise<string> {
  const form = new FormData();
  form.set(
    'file',
    new File(['%PDF-1.7\nGlencore specimen'], 'Glencore "P118317".pdf', {
      type: 'application/pdf',
    })
  );
  const res = await call(x.app, x.env, 'POST', '/api/laimon/documents', {
    cookie: x.cookieA,
    body: form,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe('GET /api/laimon/drafts/:id/file', () => {
  it('AC1: serves the stored PDF of the draft inline, for viewing', async () => {
    const x = await setup();
    const id = await uploaded(x);
    const res = await call(x.app, x.env, 'GET', `/api/laimon/drafts/${id}/file`, {
      cookie: x.cookieA,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      'inline; filename="Glencore _P118317_.pdf"'
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe('%PDF-1.7\nGlencore specimen');
  });

  it('AC4: another organisation, a signed-out visitor and an unknown draft get nothing', async () => {
    const x = await setup();
    const id = await uploaded(x);
    const path = `/api/laimon/drafts/${id}/file`;
    expect((await call(x.app, x.env, 'GET', path, { cookie: x.cookieB })).status).toBe(404);
    expect((await call(x.app, x.env, 'GET', path)).status).toBe(401);
    expect(
      (await call(x.app, x.env, 'GET', '/api/laimon/drafts/drf_nope/file', { cookie: x.cookieA }))
        .status
    ).toBe(404);
  });

  it('AC4: a draft without a PDF answers 404', async () => {
    const x = await setup();
    await x.db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
       VALUES ('drf_nofile', 'org_a', 'u1', 'purchase_contract', 'draft', 'c.pdf', '{}')`
    );
    const res = await call(x.app, x.env, 'GET', '/api/laimon/drafts/drf_nofile/file', {
      cookie: x.cookieA,
    });
    expect(res.status).toBe(404);
  });
});
