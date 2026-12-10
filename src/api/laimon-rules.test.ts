/**
 * Reading rules on the draft page: reading versions record the rules in force, teaching from the page,
 * hand edits as rules at confirm, re-read with current rules (Laimon faked), the rule behind each value,
 * and the Glencore demo. Claude is faked by `glencoreClaude`, which obeys the rules it finds in the prompt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { sampleContractConfirmBody } from '../contracts/test-support';
import type { DraftFields, ExtractedField } from '../laimon/kinds';
import type { Comparison, ReadingInfo } from '../laimon/readings';
import type { RuleOffer, ReadingRule } from '../reading-rules/rules';
import { glencoreClaude, type FakeRequest } from '../reading-rules/test-support';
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
let seen: FakeRequest[];

async function setup(key: string | null = 'sk-test'): Promise<void> {
  seen = [];
  const t = await testApp({
    fetch: glencoreClaude(seen),
    env: { ANTHROPIC_API_KEY: key ?? undefined },
  });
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
  await runSqlFile(t.db, 'db/reset-demo.sql');
  x = {
    ...t,
    admin: await signedInCookie(t.env, 'u1', 'org_hedgile'),
    member: await signedInCookie(t.env, 'u2', 'org_hedgile'),
  };
}

beforeEach(() => setup());

const send = (method: string, path: string, cookie: string, body?: unknown) =>
  call(x.app, x.env, method, `/api${path}`, { cookie, body });
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;

interface DraftPage {
  draft: { status: string; fields: DraftFields };
  readings: ReadingInfo[];
  comparison: Comparison | null;
  rules: ReadingRule[];
  fieldRules: Record<string, { id: string; instruction: string }>;
  vendor: { id: string; name: string } | null;
  laimonAvailable: boolean;
}
const page = async (draftId: string, cookie = x.admin) =>
  json<DraftPage>(await send('GET', `/laimon/drafts/${draftId}`, cookie));

/** Upload the Glencore contract PDF: the (fake) Laimon reads it into a purchase_contract draft. */
async function readContract(): Promise<string> {
  const form = new FormData();
  form.set('file', new File(['%PDF-1.7\nglencore'], 'P118317.pdf', { type: 'application/pdf' }));
  form.set('kind', 'purchase_contract');
  const res = await send('POST', '/laimon/extract', x.admin, form);
  expect(res.status).toBe(201);
  return (await json<{ draftId: string }>(res)).draftId;
}

const addRule = async (instruction: string, extra: Record<string, unknown> = {}) =>
  (
    await json<{ rule: ReadingRule }>(
      await send('POST', '/reading-rules', x.admin, {
        kind: 'purchase_contract',
        instruction,
        ...extra,
      })
    )
  ).rule;

const TEAM_RULES = [
  "Our contract number is the buyer's reference (P118317); the number printed on the contract is the seller's",
  'End date: a month only → the last day of that month',
  'Delivery date: a month only → the 15th of that month',
];

describe('reading versions record the rules in force', () => {
  it('AC4: each reading version keeps the rules that were active when it was read, as they were worded then', async () => {
    const first = await addRule(TEAM_RULES[0]!);
    const draftId = await readContract();
    // the prompt of the first reading carried the rule
    expect(seen[0]?.prompt).toContain(`- ${first.id}: ${TEAM_RULES[0]}`);

    await send('PUT', `/reading-rules/${first.id}`, x.admin, {
      instruction: "Our contract number is the buyer's reference",
    });
    const second = await addRule(TEAM_RULES[1]!);
    const off = await addRule('A rule turned off again');
    await send('PUT', `/reading-rules/${off.id}`, x.admin, { active: false });
    expect((await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin)).status).toBe(200);

    const { readings } = await page(draftId);
    expect(readings.map((r) => r.version)).toEqual([1, 2]);
    expect(readings[0]?.rules).toEqual([
      { id: first.id, instruction: TEAM_RULES[0], partnerId: null },
    ]);
    expect(readings[1]?.rules).toEqual([
      {
        id: first.id,
        instruction: "Our contract number is the buyer's reference",
        partnerId: null,
      },
      { id: second.id, instruction: TEAM_RULES[1], partnerId: null },
    ]);
  });

  it('AC4: a vendor rule is in the prompt only for a document of that vendor', async () => {
    const generic = await addRule(TEAM_RULES[2]!);
    const glencore = await addRule('Vendor rule for Glencore only', { partnerId: 'bp_glencore' });
    const draftId = await readContract();
    // the vendor is known only once the document has been read: the first reading gets the generic rules
    expect(seen[0]?.prompt).toContain(generic.id);
    expect(seen[0]?.prompt).not.toContain(glencore.id);
    await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin);
    expect(seen[1]?.prompt).toContain(`- ${glencore.id} (only for Glencore International AG)`);
    const { readings, vendor } = await page(draftId);
    expect(vendor).toMatchObject({ id: 'bp_glencore' });
    expect(readings[1]?.rules.map((r) => r.id)).toEqual([generic.id, glencore.id]);
  });
});

describe('teaching from the draft page', () => {
  it('AC5: feedback is saved as a reading rule only when the person sends the confirmed wording, with the draft as its source', async () => {
    const draftId = await readContract();
    const before = await send('GET', '/reading-rules', x.member);
    expect((await json<{ rules: unknown[] }>(before)).rules).toEqual([]);
    const taught = await send('POST', `/laimon/drafts/${draftId}/rules`, x.member, {
      rules: [
        { instruction: 'Delivery date: a month only means the 15th' },
        { instruction: 'Quantity: keep the unit as printed', partnerId: 'bp_glencore' },
      ],
    });
    expect(taught.status).toBe(201);
    const { rules } = await json<{ rules: ReadingRule[] }>(taught);
    expect(rules.map((r) => [r.kind, r.partnerId, r.sourceDraftId, r.authorId])).toEqual([
      ['purchase_contract', null, draftId, 'u2'],
      ['purchase_contract', 'bp_glencore', draftId, 'u2'],
    ]);
    // the draft page now lists them as in force
    const { rules: inForce } = await page(draftId);
    expect(inForce.map((r) => r.instruction)).toEqual(rules.map((r) => r.instruction));
    // nothing but the wording the person sent was saved; a too short one is refused
    const refused = await send('POST', `/laimon/drafts/${draftId}/rules`, x.member, {
      rules: [{ instruction: 'x' }],
    });
    expect(refused.status).toBe(400);
    expect(
      (
        await send('POST', '/laimon/drafts/drf_nope/rules', x.member, {
          rules: [{ instruction: 'abc def' }],
        })
      ).status
    ).toBe(404);
  });
});

describe('turning edits into rules at confirm', () => {
  const edit = (draftId: string, values: Record<string, string | null>) =>
    send('POST', `/laimon/drafts/${draftId}/fields`, x.admin, { values });
  const offers = async (draftId: string) =>
    (
      await json<{ offers: RuleOffer[] }>(
        await send('GET', `/laimon/drafts/${draftId}/rule-offers`, x.admin)
      )
    ).offers;
  const rulesCount = async () =>
    (await json<{ rules: unknown[] }>(await send('GET', '/reading-rules', x.admin))).rules.length;

  it('AC6: on confirm the values changed from the reading are listed with a proposed rule, and nothing is saved without a yes', async () => {
    const draftId = await readContract();
    await edit(draftId, { deliveryDate: '15/12/2018', endDate: '30/04/2019', currency: 'USD' });
    // currency was already USD: not a change from the reading
    const listed = await offers(draftId);
    expect(listed.map((o) => [o.field, o.from, o.to, o.proposal])).toEqual([
      [
        'endDate',
        'April 2019',
        '30/04/2019',
        'End date: a month only → the last day of that month',
      ],
      [
        'deliveryDate',
        'December 2018',
        '15/12/2018',
        'Delivery date: a month only → the 15th of that month',
      ],
    ]);

    const confirm = await send('POST', `/laimon/drafts/${draftId}/confirm`, x.admin, {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_glencore',
    });
    expect(confirm.status, await confirm.clone().text()).toBe(201);
    expect((await json<{ ruleOffers: number }>(confirm)).ruleOffers).toBe(2);
    expect(await rulesCount()).toBe(0);

    // a yes for one of them (the wording edited), the other stays offered
    const yes = await send('POST', `/laimon/drafts/${draftId}/rules`, x.member, {
      rules: [{ instruction: 'Delivery date: a month only → the 15th of that month, always' }],
    });
    expect(yes.status).toBe(201);
    expect(await rulesCount()).toBe(1);
    expect((await offers(draftId)).map((o) => o.field)).toEqual(['endDate']);
  });

  it('AC6: a draft without hand edits offers no rules, and a confirm of it says so', async () => {
    const draftId = await readContract();
    expect(await offers(draftId)).toEqual([]);
    const confirm = await send('POST', `/laimon/drafts/${draftId}/confirm`, x.admin, {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_glencore',
    });
    expect(confirm.status, await confirm.clone().text()).toBe(201);
    expect((await json<{ ruleOffers: number }>(confirm)).ruleOffers).toBe(0);
    expect(await rulesCount()).toBe(0);
  });
});

describe('re-read with current rules', () => {
  it('AC7: with Laimon set up the re-read starts a new reading version and the comparison appears with it', async () => {
    const draftId = await readContract();
    expect((await page(draftId)).comparison).toBeNull();
    for (const text of TEAM_RULES) await addRule(text);

    const res = await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin);
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ mode: 'laimon', version: 2 });
    const after = await page(draftId);
    expect(after.laimonAvailable).toBe(true);
    expect(after.readings.map((r) => [r.version, r.source])).toEqual([
      [1, 'laimon'],
      [2, 'laimon'],
    ]);
    expect(after.comparison?.version).toBe(2);
    expect(
      after.comparison?.changes
        .map((c) => [c.field, c.oldValue, c.newValue])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    ).toEqual([
      ['deliveryDate', 'December 2018', '15/12/2018'],
      ['endDate', 'April 2019', '30/04/2019'],
      ['ourReference', null, 'P118317'],
      ['theirReference', null, '54917731'],
    ]);
  });

  it('AC7: a value the person edited by hand is kept by the re-read until they accept the new one', async () => {
    const draftId = await readContract();
    await send('POST', `/laimon/drafts/${draftId}/fields`, x.admin, {
      values: { deliveryDate: '14/12/2018' },
    });
    for (const text of TEAM_RULES) await addRule(text);
    await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin);
    const { draft, comparison } = await page(draftId);
    expect(draft.fields.deliveryDate?.value).toBe('14/12/2018');
    expect(comparison?.changes.find((c) => c.field === 'deliveryDate')).toMatchObject({
      handEdited: true,
      applied: false,
      newValue: '15/12/2018',
    });
  });

  it('AC7: without Laimon the answer is the sentence to ask Claude, and the comparison appears when Claude reading arrives', async () => {
    await setup(null);
    // a draft read earlier (as Claude would have): version 1
    await x.db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
       VALUES ('drf_c', 'org_hedgile', 'u1', 'purchase_contract', 'draft', 'c.pdf', '{"endDate":{"value":"April 2019","confidence":0.7,"evidence":null}}')`
    );
    await x.db.execute(
      `INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, kind, fields)
       VALUES ('drr_c1', 'org_hedgile', 'drf_c', 1, 'claude', 'u1', 'purchase_contract', '{"endDate":{"value":"April 2019","confidence":0.7,"evidence":null}}')`
    );
    const res = await send('POST', '/laimon/drafts/drf_c/reread', x.admin);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await json(res)).toEqual({
      mode: 'claude',
      sentence: 'Read document drf_c in Hedgile again with the current rules.',
    });
    expect(seen).toHaveLength(0);
    expect((await page('drf_c')).laimonAvailable).toBe(false);
    expect((await page('drf_c')).comparison).toBeNull();
    // Claude's reading arrives (the connector saves it as the next version): the page now has a comparison
    await x.db.execute(
      `INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, kind, fields, previous_fields)
       VALUES ('drr_c2', 'org_hedgile', 'drf_c', 2, 'claude', 'u1', 'purchase_contract',
               '{"endDate":{"value":"30/04/2019","confidence":0.9,"evidence":null}}',
               '{"endDate":{"value":"April 2019","confidence":0.7,"evidence":null}}')`
    );
    const arrived = await page('drf_c');
    expect(arrived.comparison?.changes).toEqual([
      {
        field: 'endDate',
        oldValue: 'April 2019',
        newValue: '30/04/2019',
        handEdited: false,
        applied: false,
      },
    ]);
  });

  it('AC7: a confirmed draft cannot be read again', async () => {
    const draftId = await readContract();
    await send('POST', `/laimon/drafts/${draftId}/confirm`, x.admin, {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_glencore',
    });
    const res = await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin);
    expect(res.status).toBe(400);
  });
});

describe('the rule behind each value', () => {
  it('AC8: a value shaped by a rule shows that rule next to its evidence; the other values show none', async () => {
    const rules: ReadingRule[] = [];
    for (const text of TEAM_RULES) rules.push(await addRule(text));
    const draftId = await readContract();
    const { draft, fieldRules } = await page(draftId);
    expect(draft.fields.ourReference).toMatchObject({
      value: 'P118317',
      evidence: 'Buyer reference P118317',
      ruleId: rules[0]?.id,
    });
    expect(fieldRules.ourReference).toEqual({ id: rules[0]?.id, instruction: TEAM_RULES[0] });
    expect(fieldRules.theirReference?.id).toBe(rules[0]?.id);
    expect(fieldRules.endDate?.instruction).toBe(TEAM_RULES[1]);
    expect(fieldRules.deliveryDate?.instruction).toBe(TEAM_RULES[2]);
    expect(fieldRules.vendor).toBeUndefined();
    expect(draft.fields.vendor?.ruleId).toBeUndefined();
  });

  it('AC8: a value the person corrected by hand no longer shows the rule', async () => {
    for (const text of TEAM_RULES) await addRule(text);
    const draftId = await readContract();
    await send('POST', `/laimon/drafts/${draftId}/fields`, x.admin, {
      values: { endDate: '29/04/2019' },
    });
    const { draft, fieldRules } = await page(draftId);
    expect(draft.fields.endDate).toMatchObject({ value: '29/04/2019', edited: true });
    expect(fieldRules.endDate).toBeUndefined();
    expect(fieldRules.deliveryDate).toBeDefined();
  });
});

describe('Glencore demo', () => {
  it('AC9: read the specimen, add the team contract rules, re-read: the same draft shows our number, their reference and the two dates', async () => {
    const draftId = await readContract();
    const plain = (await page(draftId)).draft.fields;
    const value = (fields: DraftFields, name: string): ExtractedField['value'] =>
      fields[name]?.value ?? null;
    // Without rules the model takes the printed number as ours and leaves the months as written
    expect(value(plain, 'ourReference')).toBeNull();
    expect(value(plain, 'theirReference')).toBeNull();
    expect(value(plain, 'endDate')).toBe('April 2019');
    expect(value(plain, 'deliveryDate')).toBe('December 2018');

    for (const text of TEAM_RULES) await addRule(text);
    const res = await send('POST', `/laimon/drafts/${draftId}/reread`, x.admin);
    expect(await json(res)).toMatchObject({ mode: 'laimon', version: 2 });

    const after = await page(draftId);
    // the same draft: same id, one more reading version
    expect(after.readings).toHaveLength(2);
    expect(value(after.draft.fields, 'ourReference')).toBe('P118317');
    expect(value(after.draft.fields, 'theirReference')).toBe('54917731');
    expect(value(after.draft.fields, 'endDate')).toBe('30/04/2019');
    expect(value(after.draft.fields, 'deliveryDate')).toBe('15/12/2018');
    expect(Object.keys(after.fieldRules).sort()).toEqual([
      'deliveryDate',
      'endDate',
      'ourReference',
      'theirReference',
    ]);
    // the three rules were in the prompt of the second reading, and recorded with that version
    expect(seen[1]?.prompt).toContain('This team has taught these reading rules');
    expect(after.readings[1]?.rules.map((r) => r.instruction)).toEqual(TEAM_RULES);
  });
});
