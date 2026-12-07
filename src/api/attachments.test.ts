import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';

type Setup = Awaited<ReturnType<typeof testApp>>;

describe('/attachments', () => {
  let t: Setup;
  let cookie: string;

  beforeEach(async () => {
    t = await testApp();
    const db = t.db as TestDb;
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    await db.exec(
      `INSERT INTO organisations (id, slug, name) VALUES ('org_other', 'other', 'Other');
       INSERT INTO attachments (id, organisation_id, object_type, object_id, filename, content_type, size, r2_key)
       VALUES ('att_1', 'org_hedgile', 'company', 'co_x', 'deal.pdf', 'application/pdf', 3, 'k1'),
              ('att_2', 'org_other', 'company', 'co_y', 'other.pdf', 'application/pdf', 3, 'k2');`
    );
    await t.env.ATTACHMENTS.put('k1', 'pdf');
    await t.env.ATTACHMENTS.put('k2', 'pdf');
    cookie = await signedInCookie(t.env, 'u1', 'org_hedgile');
  });

  it('downloads an attachment of the own organisation', async () => {
    const res = await call(t.app, t.env, 'GET', '/attachments/att_1', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('deal.pdf');
    expect(await res.text()).toBe('pdf');
  });

  it('does not serve another organisation’s attachment or a missing one', async () => {
    expect((await call(t.app, t.env, 'GET', '/attachments/att_2', { cookie })).status).toBe(404);
    expect((await call(t.app, t.env, 'GET', '/attachments/nope', { cookie })).status).toBe(404);
  });

  it('needs sign-in', async () => {
    expect((await call(t.app, t.env, 'GET', '/attachments/att_1')).status).toBe(401);
  });
});
