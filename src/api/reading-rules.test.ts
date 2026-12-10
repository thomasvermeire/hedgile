/** Settings > Document reading: the API behind it. Members read; admins write; each rule records who, when and from which document. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReadingRule } from '../reading-rules/rules';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

interface Ctx {
  app: Awaited<ReturnType<typeof testApp>>['app'];
  env: Env;
  db: TestDb;
  admin: string;
  member: string;
}

let x: Ctx;

beforeEach(async () => {
  const t = await testApp();
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u2',
    email: 'm@x.test',
    role: 'user',
  });
  await t.db.execute("UPDATE users SET name = 'Ann Admin' WHERE id = 'u1'");
  await runSqlFile(t.db, 'db/reset-demo.sql');
  x = {
    ...t,
    admin: await signedInCookie(t.env, 'u1', 'org_hedgile'),
    member: await signedInCookie(t.env, 'u2', 'org_hedgile'),
  };
});

const send = (method: string, path: string, cookie: string, body?: unknown) =>
  call(x.app, x.env, method, `/api/reading-rules${path}`, { cookie, body });
const list = async (cookie = x.admin) =>
  (await (await send('GET', '', cookie)).json()) as {
    rules: ReadingRule[];
    kinds: { id: string }[];
    vendors: { id: string; name: string }[];
    isAdmin: boolean;
  };

const base = {
  kind: 'purchase_contract',
  instruction: "Our contract number is the buyer's reference",
};

describe('Settings > Document reading API', () => {
  it('AC1: an admin adds, edits and turns off rules and the list shows them', async () => {
    const added = await send('POST', '', x.admin, { ...base, example: 'P118317 not 54917731' });
    expect(added.status).toBe(201);
    const { rule } = (await added.json()) as { rule: ReadingRule };
    expect(rule).toMatchObject({
      kind: 'purchase_contract',
      instruction: base.instruction,
      example: 'P118317 not 54917731',
      partnerId: null,
      active: true,
    });

    const edited = await send('PUT', `/${rule.id}`, x.admin, {
      instruction: "Our number is the buyer's reference (P...)",
    });
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as { rule: ReadingRule }).rule.instruction).toBe(
      "Our number is the buyer's reference (P...)"
    );

    const off = await send('PUT', `/${rule.id}`, x.admin, { active: false });
    expect(((await off.json()) as { rule: ReadingRule }).rule.active).toBe(false);
    expect((await list()).rules.map((r) => [r.id, r.active])).toEqual([[rule.id, false]]);
    const on = await send('PUT', `/${rule.id}`, x.admin, { active: true });
    expect(((await on.json()) as { rule: ReadingRule }).rule.active).toBe(true);

    const actions = await x.db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_type = 'reading_rule' ORDER BY seq"
    );
    expect(actions.map((a) => a.action)).toEqual([
      'reading_rule.added',
      'reading_rule.edited',
      'reading_rule.turned_off',
      'reading_rule.turned_on',
    ]);
  });

  it('AC1: rules are listed per document kind and optionally per vendor, and a vendor must be one of the organisation', async () => {
    await send('POST', '', x.admin, base);
    await send('POST', '', x.admin, {
      kind: 'purchase_contract',
      instruction: 'Delivery date: a month only → the 15th of that month',
      partnerId: 'bp_glencore',
    });
    await send('POST', '', x.admin, { kind: 'final_invoice', instruction: 'Use the net total' });

    const all = await list();
    expect(all.rules).toHaveLength(3);
    expect(all.kinds.map((k) => k.id)).not.toContain('company');
    expect(all.vendors.map((v) => v.id)).toContain('bp_glencore');
    const contract = all.rules.filter((r) => r.kind === 'purchase_contract');
    expect(contract.map((r) => r.partnerName)).toEqual([null, 'Glencore International AG']);

    const refused = await send('POST', '', x.admin, {
      ...base,
      instruction: 'Other',
      partnerId: 'bp_nope',
    });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { issues: Record<string, string> }).issues.partnerId).toMatch(
      /vendors/
    );
    const twin = await send('POST', '', x.admin, base);
    expect(twin.status).toBe(400);
    const unknownKind = await send('POST', '', x.admin, { ...base, kind: 'company' });
    expect(unknownKind.status).toBe(400);
  });

  it('AC1: a member reads the rules but cannot add, edit or turn them off', async () => {
    const { rule } = (await (await send('POST', '', x.admin, base)).json()) as {
      rule: ReadingRule;
    };
    const seen = await list(x.member);
    expect(seen.isAdmin).toBe(false);
    expect(seen.rules.map((r) => r.id)).toEqual([rule.id]);
    expect(
      (await send('POST', '', x.member, { ...base, instruction: 'Another rule' })).status
    ).toBe(403);
    expect((await send('PUT', `/${rule.id}`, x.member, { active: false })).status).toBe(403);
    expect((await list()).rules[0]?.active).toBe(true);
    expect((await send('PUT', '/rul_nope', x.admin, { active: false })).status).toBe(404);
  });

  it('AC2: a rule stores its author, the date and, when taught from a draft, that source document', async () => {
    await x.db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
       VALUES ('drf_src', 'org_hedgile', 'u2', 'purchase_contract', 'draft', 'p118317.pdf', '{}')`
    );
    const taught = await call(x.app, x.env, 'POST', '/api/laimon/drafts/drf_src/rules', {
      cookie: x.member,
      body: { rules: [{ instruction: base.instruction }] },
    });
    expect(taught.status).toBe(201);
    const added = await send('POST', '', x.admin, { ...base, instruction: 'Set by an admin' });
    expect(added.status).toBe(201);

    const rules = (await list()).rules;
    const fromDraft = rules.find((r) => r.instruction === base.instruction);
    expect(fromDraft).toMatchObject({
      authorId: 'u2',
      sourceDraftId: 'drf_src',
      author: 'm@x.test',
    });
    expect(fromDraft?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}/);
    const own = rules.find((r) => r.instruction === 'Set by an admin');
    expect(own).toMatchObject({ authorId: 'u1', author: 'Ann Admin', sourceDraftId: null });
    const audit = await x.db.first<{ details: { sourceDraftId: string } }>(
      "SELECT details FROM audit_log WHERE action = 'reading_rule.added' AND user_id = 'u2'"
    );
    expect(audit?.details.sourceDraftId).toBe('drf_src');
  });

  it('AC1: a member may teach a rule from a draft but not turn it off', async () => {
    await x.db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
       VALUES ('drf_src', 'org_hedgile', 'u2', 'final_invoice', 'draft', 'f.pdf', '{}')`
    );
    const taught = await call(x.app, x.env, 'POST', '/api/laimon/drafts/drf_src/rules', {
      cookie: x.member,
      body: { rules: [{ instruction: 'Use the net total' }] },
    });
    expect(taught.status).toBe(201);
    const { rules } = (await taught.json()) as { rules: ReadingRule[] };
    expect(rules[0]?.kind).toBe('final_invoice');
    expect((await send('PUT', `/${rules[0]?.id}`, x.member, { active: false })).status).toBe(403);
  });
});
