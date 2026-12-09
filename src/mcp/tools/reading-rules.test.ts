/** Reading rules through Claude: list, add and update them, hand them out with the document kinds, and record which rule shaped a value. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith, type Setup } from '../../checks/test-support';
import { fixtureResponse } from '../../laimon/specimens';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;
let mia: string;
let bob: string;

interface RuleView {
  id: string;
  kind: string;
  instruction: string;
  example: string | null;
  vendor: { id: string; name: string } | null;
  active: boolean;
  taughtBy: string | null;
  sourceDraftId: string | null;
  url: string;
}

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  await h.addUser({
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    sub: 'mia',
    email: 'mia@x.test',
    name: 'Mia Member',
    role: 'user',
  });
  mia = await h.token('mia');
  await h.addUser({ orgId: 'org_rival', orgName: 'Rival', sub: 'bob', email: 'b@r.test' });
  bob = await h.token('bob');
});

const add = (token: string, args: Record<string, unknown>) =>
  h.callTool<RuleView>(token, 'add_reading_rule', {
    kind: 'purchase_contract',
    instruction: "Our contract number is the buyer's reference",
    ...args,
  });
const list = (token: string, args: Record<string, unknown> = {}) =>
  h.callTool<{ items: RuleView[]; total: number }>(token, 'list_reading_rules', args);

describe('reading rule tools', () => {
  it('AC1: Claude adds, lists, edits and turns off rules, filtered by kind and vendor', async () => {
    const generic = await add(ann, { example: 'P118317 not 54917731' });
    expect(generic.isError, generic.text).toBe(false);
    expect(generic.data).toMatchObject({
      kind: 'purchase_contract',
      vendor: null,
      active: true,
      example: 'P118317 not 54917731',
      taughtBy: 'Ann Admin',
    });
    expect(generic.data.url).toMatch(/\/settings\/document-reading$/);
    const glencore = await add(ann, {
      instruction: 'Delivery date: a month only → the 15th of that month',
      vendorId: 'bp_glencore',
    });
    expect(glencore.data.vendor).toEqual({ id: 'bp_glencore', name: 'Glencore International AG' });
    await add(ann, { kind: 'final_invoice', instruction: 'Use the net total' });

    expect((await list(ann)).data.total).toBe(3);
    expect(
      (await list(ann, { kind: 'final_invoice' })).data.items.map((r) => r.instruction)
    ).toEqual(['Use the net total']);
    // a vendor filter gives that vendor's rules and the ones for every vendor
    expect(
      (await list(ann, { kind: 'purchase_contract', vendorId: 'bp_glencore' })).data.items.length
    ).toBe(2);
    expect(
      (
        await list(ann, { kind: 'purchase_contract', vendorId: 'bp_another_vendor' })
      ).data.items.map((r) => r.id)
    ).toEqual([generic.data.id]);

    const edited = await h.callTool<RuleView>(ann, 'update_reading_rule', {
      ruleId: generic.data.id,
      instruction: "Our number is the buyer's reference",
      vendorId: 'bp_glencore',
    });
    expect(edited.isError, edited.text).toBe(false);
    expect(edited.data).toMatchObject({
      instruction: "Our number is the buyer's reference",
      vendor: { id: 'bp_glencore' },
    });
    const off = await h.callTool<RuleView>(ann, 'update_reading_rule', {
      ruleId: generic.data.id,
      active: false,
    });
    expect(off.data.active).toBe(false);
    // turned-off rules are left out unless asked for
    expect((await list(ann)).data.total).toBe(2);
    expect((await list(ann, { includeOff: true })).data.total).toBe(3);

    const bad = await h.callTool(ann, 'add_reading_rule', {
      kind: 'company',
      instruction: 'Nope nope',
    });
    expect(bad.isError).toBe(true);
    const missing = await h.callTool(ann, 'update_reading_rule', {
      ruleId: 'rul_nope',
      active: false,
    });
    expect(missing.isError).toBe(true);
  });

  it('AC1: a member reads rules but only an admin adds one without a draft or edits or turns one off', async () => {
    const rule = await add(ann, {});
    expect((await list(mia)).data.total).toBe(1);
    const refused = await add(mia, { instruction: 'A member rule' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe('Only an admin can do this');
    const off = await h.callTool(mia, 'update_reading_rule', {
      ruleId: rule.data.id,
      active: false,
    });
    expect(off.isError).toBe(true);
    expect(off.text).toBe('Only an admin can do this');
    // from a draft a member may teach a rule
    const draft = await h.callTool<{ draftId: string }>(mia, 'create_document_draft', {
      kind: 'purchase_contract',
      fileName: 'c.pdf',
      fields: fixtureResponse('purchase_contract'),
    });
    const taught = await add(mia, {
      instruction: 'Quantity: keep the unit as printed',
      sourceDraftId: draft.data.draftId,
    });
    expect(taught.isError, taught.text).toBe(false);
    expect(taught.data).toMatchObject({
      taughtBy: 'Mia Member',
      sourceDraftId: draft.data.draftId,
    });
  });

  it('AC2: a rule added through Claude stores the signed-in person, the date and the source draft, and the audit says via Claude', async () => {
    const draft = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
      kind: 'purchase_contract',
      fileName: 'c.pdf',
      fields: fixtureResponse('purchase_contract'),
    });
    const rule = await add(ann, { sourceDraftId: draft.data.draftId });
    const row = await s.t.db.first<{
      createdBy: string;
      createdAt: string;
      sourceDraftId: string;
    }>(
      `SELECT created_by AS "createdBy", created_at AS "createdAt", source_draft_id AS "sourceDraftId"
         FROM reading_rules WHERE id = $1`,
      [rule.data.id]
    );
    expect(row).toMatchObject({ createdBy: 'u1', sourceDraftId: draft.data.draftId });
    expect(row?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}/);
    const audit = await s.t.db.first<{ userId: string; details: Record<string, unknown> }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE action = 'reading_rule.added' AND object_id = $1`,
      [rule.data.id]
    );
    expect(audit?.userId).toBe('u1');
    expect(audit?.details).toMatchObject({ via: 'claude', sourceDraftId: draft.data.draftId });
    // a draft of another organisation, or of another kind, is no source
    expect((await add(ann, { sourceDraftId: 'drf_nope' })).isError).toBe(true);
    expect(
      (await add(ann, { kind: 'final_invoice', sourceDraftId: draft.data.draftId })).isError
    ).toBe(true);
  });
});

describe('list_document_kinds hands out the rules', () => {
  interface Kinds {
    kinds: {
      id: string;
      readingRules: {
        id: string;
        instruction: string;
        example: string | null;
        vendor: { id: string; name: string } | null;
      }[];
    }[];
  }
  const kinds = (token: string) => h.callTool<Kinds>(token, 'list_document_kinds');

  it("AC3: each kind comes with the organisation's active rules and their instructions; vendor rules name their vendor", async () => {
    const generic = await add(ann, { example: 'illustration' });
    const vendor = await add(ann, { instruction: 'Vendor only rule', vendorId: 'bp_glencore' });
    const gone = await add(ann, { instruction: 'Turned off rule' });
    await h.callTool(ann, 'update_reading_rule', { ruleId: gone.data.id, active: false });
    await add(ann, { kind: 'final_invoice', instruction: 'Use the net total' });

    for (const token of [ann, mia]) {
      const res = await kinds(token);
      expect(res.isError, res.text).toBe(false);
      const contract = res.data.kinds.find((k) => k.id === 'purchase_contract');
      expect(contract?.readingRules).toEqual([
        {
          id: generic.data.id,
          instruction: generic.data.instruction,
          example: 'illustration',
          vendor: null,
        },
        {
          id: vendor.data.id,
          instruction: 'Vendor only rule',
          example: null,
          vendor: { id: 'bp_glencore', name: 'Glencore International AG' },
        },
      ]);
      expect(res.data.kinds.find((k) => k.id === 'final_invoice')?.readingRules).toHaveLength(1);
      expect(res.data.kinds.find((k) => k.id === 'proforma_invoice')?.readingRules).toEqual([]);
    }
    // another organisation gets none of them
    const rival = await kinds(bob);
    expect(rival.data.kinds.every((k) => k.readingRules.length === 0)).toBe(true);
  });
});

describe('Claude readings and the rules', () => {
  const read = (rules: Record<string, string | undefined>, documentId?: string) =>
    h.callTool<{ draftId: string; version: number }>(ann, 'create_document_draft', {
      kind: 'purchase_contract',
      ...(documentId ? { documentId } : { fileName: 'c.pdf' }),
      fields: {
        ...fixtureResponse('purchase_contract'),
        ...Object.fromEntries(
          Object.entries(rules).map(([field, ruleId]) => [
            field,
            { value: 'x', confidence: 0.9, evidence: 'passage', ...(ruleId ? { ruleId } : {}) },
          ])
        ),
      },
    });

  it('AC4: a reading saved through Claude records the rules that were active, with their wording of then', async () => {
    const rule = await add(ann, {});
    const off = await add(ann, { instruction: 'Turned off rule' });
    await h.callTool(ann, 'update_reading_rule', { ruleId: off.data.id, active: false });
    const first = await read({});
    const rows = () =>
      s.t.db.query<{ version: number; rules: { id: string; instruction: string }[] }>(
        'SELECT version, rules FROM draft_readings WHERE draft_id = $1 ORDER BY version',
        [first.data.draftId]
      );
    expect(await rows()).toEqual([
      {
        version: 1,
        rules: [{ id: rule.data.id, instruction: rule.data.instruction, partnerId: null }],
      },
    ]);
    await h.callTool(ann, 'update_reading_rule', {
      ruleId: rule.data.id,
      instruction: 'New wording here',
    });
    const next = await add(ann, { instruction: 'A second rule' });
    expect((await read({}, first.data.draftId)).data.version).toBe(2);
    const after = await rows();
    expect(after[0]?.rules[0]?.instruction).toBe(rule.data.instruction);
    expect(after[1]?.rules.map((r) => [r.id, r.instruction])).toEqual([
      [rule.data.id, 'New wording here'],
      [next.data.id, 'A second rule'],
    ]);
  });

  it('AC8: a field can name the rule that shaped it; it is stored with the value and an unknown rule is refused', async () => {
    const rule = await add(ann, {});
    const made = await read({ ourReference: rule.data.id });
    expect(made.isError, made.text).toBe(false);
    const draft = await s.t.db.first<{
      fields: Record<string, { ruleId?: string; evidence: string }>;
    }>('SELECT fields FROM extraction_drafts WHERE id = $1', [made.data.draftId]);
    expect(draft?.fields.ourReference).toMatchObject({ ruleId: rule.data.id, evidence: 'passage' });
    expect(draft?.fields.vendor?.ruleId).toBeUndefined();
    const unknown = await read({ ourReference: 'rul_nope' });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(/fields\.ourReference\.ruleId/);
    // a rule of another document kind is not one for this kind
    const other = await add(ann, { kind: 'final_invoice', instruction: 'Use the net total' });
    expect((await read({ ourReference: other.data.id })).isError).toBe(true);
  });
});
