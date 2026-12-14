import { beforeEach, describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

interface Listing {
  parameters: {
    key: string;
    value: string;
    unit: string;
    history: { oldValue: unknown; newValue: unknown; userEmail: string | null }[];
  }[];
  isAdmin: boolean;
}

const KEY = 'three_way_match_tolerance_pct';

describe('/api/parameters', () => {
  let t: TestApp;
  let admin: string;
  let user: string;

  beforeEach(async () => {
    t = await testApp();
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_a',
      email: 'a@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_b',
      email: 'b@x.test',
    });
    admin = await signedInCookie(t.env, 'u_a', 'org_hedgile');
    user = await signedInCookie(t.env, 'u_b', 'org_hedgile');
  });

  const put = (cookie: string, key: string, value: unknown) =>
    call(t.app, t.env, 'PUT', `/api/parameters/${key}`, { cookie, body: { value } });
  const list = async (cookie: string) =>
    (await (await call(t.app, t.env, 'GET', '/api/parameters', { cookie })).json()) as Listing;

  it('is 401 without a session', async () => {
    expect((await call(t.app, t.env, 'GET', '/api/parameters')).status).toBe(401);
  });

  it('lists the parameter with its seeded value, unit and an empty history', async () => {
    const body = await list(user);
    expect(body.isAdmin).toBe(false);
    expect(body.parameters).toEqual([
      expect.objectContaining({ key: KEY, value: '5', unit: '%', history: [] }),
      expect.objectContaining({
        key: 'receipt_deviation_threshold_pct',
        value: '10',
        unit: '%',
        history: [],
      }),
      expect.objectContaining({
        key: 'price_outlier_threshold_pct',
        value: '10',
        unit: '%',
        history: [],
      }),
      expect.objectContaining({
        key: 'price_display_decimals',
        value: '5',
        unit: 'decimals',
        history: [],
      }),
      expect.objectContaining({
        key: 'quantity_display_decimals',
        value: '3',
        unit: 'decimals',
        history: [],
      }),
      expect.objectContaining({
        key: 'invoice_recalc_amount_tolerance',
        value: '0.01',
        unit: 'USD',
        history: [],
      }),
      expect.objectContaining({
        key: 'invoice_recalc_quantity_tolerance_pct',
        value: '0.001',
        unit: '%',
        history: [],
      }),
    ]);
  });

  it('AC1 lists Quantity decimals on Pricing and Hedging lines (default 3); an admin changes it with old and new value audited, a member cannot', async () => {
    const QTY = 'quantity_display_decimals';
    const row = (body: Listing) => body.parameters.find((p) => p.key === QTY);
    const listed = (await list(user)).parameters.find((p) => p.key === QTY) as
      (Listing['parameters'][number] & { label?: string; default?: string }) | undefined;
    expect(listed).toMatchObject({
      label: 'Quantity decimals on Pricing and Hedging lines',
      value: '3',
      default: '3',
      unit: 'decimals',
    });

    expect((await put(user, QTY, '2')).status).toBe(403);
    expect(row(await list(admin))?.value).toBe('3');

    expect((await put(admin, QTY, '9')).status).toBe(400);
    expect((await put(admin, QTY, '2')).status).toBe(200);
    const after = row(await list(admin));
    expect(after?.value).toBe('2');
    expect(after?.history[0]).toMatchObject({ oldValue: 3, newValue: 2, userEmail: 'a@x.test' });
    const audit = await t.db.query<{ action: string; details: Record<string, unknown> }>(
      "SELECT action, details FROM audit_log WHERE object_type = 'parameter' AND object_id = $1",
      [QTY]
    );
    expect(audit).toEqual([
      {
        action: 'parameter.changed',
        details: expect.objectContaining({ key: QTY, oldValue: 3, newValue: 2 }),
      },
    ]);
  });

  it('an admin changes it; the history says who, old and new', async () => {
    expect((await put(admin, KEY, '7.5')).status).toBe(200);
    const body = await list(admin);
    expect(body.parameters[0]?.value).toBe('7.5');
    expect(body.parameters[0]?.history[0]).toMatchObject({
      oldValue: 5,
      newValue: 7.5,
      userEmail: 'a@x.test',
    });
  });

  it('invalid values are 400 on the key, an unknown key is 404, a user is 403', async () => {
    const bad = await put(admin, KEY, '0');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { issues: Record<string, string> }).issues[KEY]).toBeTruthy();
    expect((await put(admin, KEY, 'abc')).status).toBe(400);
    expect((await put(admin, 'nope', '1')).status).toBe(404);
    expect((await put(user, KEY, '9')).status).toBe(403);
    expect((await list(admin)).parameters[0]?.value).toBe('5');
  });

  const putMany = (cookie: string, values: Record<string, unknown>) =>
    call(t.app, t.env, 'PUT', '/api/parameters', { cookie, body: { values } });

  it('AC5: an admin saves several values at once, each audited as parameter.changed', async () => {
    const res = await putMany(admin, { [KEY]: '6', receipt_deviation_threshold_pct: '12' });
    expect(res.status).toBe(200);
    const body = await list(admin);
    expect(body.parameters[0]?.value).toBe('6');
    expect(body.parameters[1]?.value).toBe('12');
    expect(body.parameters[0]?.history[0]).toMatchObject({ oldValue: 5, newValue: 6 });
    expect(body.parameters[1]?.history[0]).toMatchObject({ oldValue: 10, newValue: 12 });
  });

  it('AC5: one invalid value refuses the whole save with its message on that key', async () => {
    const res = await putMany(admin, { [KEY]: '6', receipt_deviation_threshold_pct: 'abc' });
    expect(res.status).toBe(400);
    const issues = ((await res.json()) as { issues: Record<string, string> }).issues;
    expect(issues.receipt_deviation_threshold_pct).toBeTruthy();
    expect(issues[KEY]).toBeUndefined();
    expect((await list(admin)).parameters[0]?.value).toBe('5');
  });

  it('AC5: a member cannot save, an unknown or rounding key is 404', async () => {
    expect((await putMany(user, { [KEY]: '6' })).status).toBe(403);
    expect((await putMany(admin, { nope: '6' })).status).toBe(404);
    expect((await putMany(admin, { value_decimals: '3' })).status).toBe(404);
  });

  it('AC1: the listing carries a one-line hint and the default of each parameter', async () => {
    const first = (await list(admin)).parameters[0] as unknown as { hint: string; default: string };
    expect(first.hint).toBeTruthy();
    expect(first.default).toBe('5');
  });
});
