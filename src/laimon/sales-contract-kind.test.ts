/**
 * The sales contract document kind (story 6b1f1579): a sales contract PDF read into a draft and confirmed
 * into a SALES contract with a customer, with incoterm (rule, named place, version) and country of origin.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { sampleContractConfirmBody } from '../contracts/test-support';
import { helpTopic } from '../help/help';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile } from '../test/db';
import { confirmBody, prefillFor } from './confirm-form';
import { recordUrl } from './document-state';
import { extractionKinds, type DraftFields } from './kinds';
import { serverExtractionKinds } from './kinds.server';
import { fixtureResponse } from './specimens';

const INCOTERM_FIELDS = ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry'];

function fakeClaude(answer: unknown): typeof fetch {
  return async () =>
    new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify(answer) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
}

/** The sales specimen with the delivery terms and origin left out, as a contract that does not state them. */
function withoutTerms() {
  const fields = fixtureResponse('sales_contract');
  for (const name of INCOTERM_FIELDS) fields[name] = { value: null, confidence: 0, evidence: null };
  return fields;
}

describe('the sales contract kind', () => {
  it('AC1 has the incoterm and origin fields with the purchase kind’s reading instructions, and the roles of a sale', () => {
    const info = extractionKinds.sales_contract!;
    const kind = serverExtractionKinds.sales_contract!;
    for (const name of INCOTERM_FIELDS) {
      expect(Object.keys(info.fields), name).toContain(name);
      expect(Object.keys(kind.schema.shape), name).toContain(name);
      expect(info.fields[name]).toBe(extractionKinds.purchase_contract!.fields[name]);
    }
    expect(kind.instructions).toMatch(/delivery or shipment terms clause/);
    expect(kind.instructions).toMatch(/material or origin clause/);
    expect(kind.instructions).toMatch(/EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU or DDP/);
    // the same delivery terms sentence, word for word, as on the purchase side
    const sentence = /Delivery terms: [^]*?leave it empty when the contract does not state it\./;
    expect(kind.instructions.match(sentence)?.[0]).toBe(
      serverExtractionKinds.purchase_contract!.instructions.match(sentence)?.[0]
    );
    // roles: the counterparty is the buyer (our customer); our number is the seller's own number
    expect(Object.keys(info.fields)).toEqual(expect.arrayContaining(['customer', 'seller']));
    expect(Object.keys(info.fields)).not.toContain('vendor');
    expect(kind.instructions).toMatch(/we are the seller and the counterparty is the buyer/);
    expect(kind.instructions).toMatch(/ourReference\) is the seller’s own number/);
    expect(kind.instructions).toMatch(/theirReference\) is the buyer’s purchase order/);
  });

  it('AC1 the help names the sales contract kind next to the purchase one', () => {
    const sales = JSON.stringify(helpTopic('sales'));
    expect(sales).toContain('sales_contract');
    expect(sales).toMatch(/Incoterms rule, named place, version\) and the country of origin/);
    expect(JSON.stringify(helpTopic('claude'))).toMatch(/purchase and sales contracts/);
  });

  it('AC4 values the document does not state prefill empty, never a default', () => {
    const start = prefillFor('sales_contract', withoutTerms());
    expect(start).toMatchObject({
      incoterm: '',
      incotermPlace: '',
      incotermVersion: '',
      originCountry: '',
      originText: '',
    });
    const form = new FormData();
    for (const [k, v] of Object.entries({
      partnerId: 'bp_traxys_fe',
      materialId: 'mat_m0001',
      postingDate: '2018-11-20',
      ...start,
    }))
      form.set(k, v);
    const built = confirmBody('sales_contract', form);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion'])
      expect(built.body, name).not.toHaveProperty(name);
    const item = (built.body.items as Record<string, unknown>[])[0]!;
    expect(item).not.toHaveProperty('originCountry');
    expect(item).not.toHaveProperty('originText');
  });

  it('AC2 the confirm form starts with the sales specimen’s terms and our / their numbers the right way round', () => {
    const start = prefillFor('sales_contract', fixtureResponse('sales_contract') as DraftFields);
    expect(start).toMatchObject({
      ourReference: 'S118360',
      externalNumber: 'TFE-PO-2018-0071',
      incoterm: 'CIF',
      incotermPlace: 'Shanghai, China',
      incotermVersion: '2020',
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
    expect(recordUrl('sales_contract', 'c1')).toBe('/process/sales/contracts/c1');
  });
});

describe('confirming a sales contract draft', () => {
  let x: Awaited<ReturnType<typeof testApp>> & { cookie: string };
  let answer: unknown;
  beforeEach(async () => {
    answer = fixtureResponse('sales_contract');
    const t = await testApp({
      fetch: (async (...args: Parameters<typeof fetch>) =>
        fakeClaude(answer)(...args)) as typeof fetch,
      env: { ANTHROPIC_API_KEY: 'sk-test' },
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    await runSqlFile(t.db, 'db/reset-demo.sql');
    x = { ...t, cookie: await signedInCookie(t.env, 'u1', 'org_hedgile') };
  });

  async function readDraft(kind = 'sales_contract'): Promise<string> {
    const form = new FormData();
    form.set('file', new File(['%PDF-1.7\nsales'], 's.pdf', { type: 'application/pdf' }));
    form.set('kind', kind);
    const read = await call(x.app, x.env, 'POST', '/api/laimon/extract', {
      cookie: x.cookie,
      body: form,
    });
    expect(read.status).toBe(201);
    return ((await read.json()) as { draftId: string }).draftId;
  }

  async function confirm(
    draftId: string,
    overrides: Record<string, unknown>,
    item: Record<string, unknown> = {}
  ) {
    const base: Record<string, unknown> = {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_traxys_fe',
      ...overrides,
    };
    const items = (base.items as Record<string, unknown>[]).map((i) => ({ ...i, ...item }));
    return call(x.app, x.env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie: x.cookie,
      body: { ...base, items },
    });
  }

  type Stored = {
    direction: string;
    number: string;
    partnerId: string;
    ourReference: string | null;
    externalNumber: string | null;
    incoterm: string | null;
    incotermPlace: string | null;
    incotermVersion: string | null;
    items: Record<string, unknown>[];
  };
  const contract = async (id: string) =>
    (await (
      await call(x.app, x.env, 'GET', `/api/contracts/${id}`, { cookie: x.cookie })
    ).json()) as Stored;

  it('AC2 stores the incoterm rule, named place, version and the item’s origin on a new SALES contract SC000001', async () => {
    const draftId = await readDraft();
    const res = await confirm(
      draftId,
      {
        ourReference: 'S118360',
        externalNumber: 'TFE-PO-2018-0071',
        incoterm: 'CIF',
        incotermPlace: 'Shanghai, China',
        incotermVersion: '2020',
      },
      { originCountry: 'NC', originText: 'New Caledonia' }
    );
    expect(res.status, await res.clone().text()).toBe(201);
    const done = (await res.json()) as { id: string; redirectTo: string };
    expect(done.redirectTo).toBe(`/process/sales/contracts/${done.id}`);
    const stored = await contract(done.id);
    expect(stored).toMatchObject({
      direction: 'sales',
      number: 'SC000001',
      partnerId: 'bp_traxys_fe',
      ourReference: 'S118360',
      externalNumber: 'TFE-PO-2018-0071',
      incoterm: 'CIF',
      incotermPlace: 'Shanghai, China',
      incotermVersion: '2020',
    });
    expect(stored.items[0]).toMatchObject({ originCountry: 'NC', originText: 'New Caledonia' });
    const status = (await (
      await call(x.app, x.env, 'GET', `/api/laimon/documents/${draftId}`, { cookie: x.cookie })
    ).json()) as { state: string; objectId: string };
    expect(status).toMatchObject({ state: 'confirmed', objectId: done.id });
  });

  it('AC2 a sales contract is made with a customer: a vendor is refused and the draft stays open', async () => {
    const draftId = await readDraft();
    const res = await confirm(draftId, { partnerId: 'bp_glencore' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/Choose one of your customers/);
    const again = await confirm(draftId, {});
    expect(again.status).toBe(201);
  });

  it('AC3 an unknown incoterm rule is refused with the same message as on the purchase side', async () => {
    const sales = await confirm(await readDraft(), { incoterm: 'FOT' });
    expect(sales.status).toBe(400);
    const salesIssues = (await sales.json()) as { issues: Record<string, string> };
    expect(salesIssues.issues.incoterm).toMatch(/^Choose an Incoterms 2020 rule: EXW, FCA/);

    answer = fixtureResponse('purchase_contract');
    const purchase = await confirm(await readDraft('purchase_contract'), {
      partnerId: 'bp_glencore',
      incoterm: 'FOT',
    });
    expect(purchase.status).toBe(400);
    const purchaseIssues = (await purchase.json()) as { issues: Record<string, string> };
    expect(salesIssues.issues.incoterm).toBe(purchaseIssues.issues.incoterm);
  });

  it('AC4 values the document does not state stay null on the confirmed contract', async () => {
    answer = withoutTerms();
    const draftId = await readDraft();
    const drafted = (await (
      await call(x.app, x.env, 'GET', `/api/laimon/drafts/${draftId}`, { cookie: x.cookie })
    ).json()) as { draft: { fields: DraftFields } };
    for (const name of INCOTERM_FIELDS)
      expect(drafted.draft.fields[name], name).toEqual({
        value: null,
        confidence: 0,
        evidence: null,
      });
    const res = await confirm(draftId, {});
    expect(res.status, await res.clone().text()).toBe(201);
    const stored = await contract(((await res.json()) as { id: string }).id);
    expect(stored).toMatchObject({ incoterm: null, incotermPlace: null, incotermVersion: null });
    expect(stored.items[0]).toMatchObject({ originCountry: null, originText: null });
  });
});
