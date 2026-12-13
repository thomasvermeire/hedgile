/**
 * Incoterm and country of origin in the purchase contract draft: the kind's fields and reading
 * instruction (AC6), what the confirm form starts with, and the Glencore specimen (AC7).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { sampleContractConfirmBody } from '../contracts/test-support';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile } from '../test/db';
import { claudeExtractor } from './claude.server';
import { confirmBody, prefillFor } from './confirm-form';
import { extractionKinds, type DraftFields } from './kinds';
import { serverExtractionKinds } from './kinds.server';
import { compareToReference, fixtureResponse, specimens } from './specimens';

const field = (value: string | null) => ({ value, confidence: 0.9, evidence: null });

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

describe('the purchase contract kind reads incoterm and origin', () => {
  it('AC6 the kind has the incoterm and origin fields and a reading instruction for them', () => {
    const fields = Object.keys(extractionKinds.purchase_contract!.fields);
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry'])
      expect(fields, name).toContain(name);
    const kind = serverExtractionKinds.purchase_contract!;
    expect(Object.keys(kind.schema.shape)).toContain('originCountry');
    expect(kind.instructions).toMatch(/delivery or shipment terms clause/);
    expect(kind.instructions).toMatch(/material or origin clause/);
    expect(kind.instructions).toMatch(/EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU or DDP/);
  });

  it('AC6 the confirm form starts with them and posts them as the contract takes them', () => {
    const start = prefillFor('purchase_contract', {
      incoterm: field('FOB'),
      incotermPlace: field('Port of Prony Bay, New Caledonia'),
      incotermVersion: field('Incoterms 2010'),
      originCountry: field('New Caledonia'),
    } as DraftFields);
    expect(start).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2010',
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
    const form = new FormData();
    for (const [k, v] of Object.entries({
      partnerId: 'bp_1',
      materialId: 'mat_1',
      quantity: '355',
      unit: 'mt',
      currency: 'USD',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      postingDate: '2018-11-18',
      ...start,
    }))
      form.set(k, v);
    const result = confirmBody('purchase_contract', form);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2010',
    });
    expect((result.body.items as Record<string, unknown>[])[0]).toMatchObject({
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
  });

  it('AC6 a reading that puts rule and place together, or an origin that is no country, still prefills', () => {
    const combined = prefillFor('purchase_contract', {
      incoterm: field('CIF Rotterdam, Netherlands'),
      originCountry: field('Atlantis'),
    } as DraftFields);
    expect(combined).toMatchObject({
      incoterm: 'CIF',
      incotermPlace: 'Rotterdam, Netherlands',
      incotermVersion: '2020',
      originCountry: '', // no ISO code found: the person chooses
      originText: 'Atlantis',
    });
    expect(
      prefillFor('purchase_contract', { incoterm: field('Free on board') } as DraftFields)
    ).toMatchObject({ incoterm: '', incotermPlace: '', incotermVersion: '' });
  });

  it('AC7 Glencore P118317 / 54917731: FOB, Port of Prony Bay, New Caledonia, 2020, origin NC', async () => {
    const s = specimens.find((x) => x.id === 'Contract P118317')!;
    const extractor = claudeExtractor({
      config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
      fetch: fakeClaude(fixtureResponse('purchase_contract')),
    });
    const { fields } = await extractor.extract(
      serverExtractionKinds.purchase_contract!,
      new TextEncoder().encode('%PDF-1.7\nspecimen').buffer as ArrayBuffer
    );
    expect(compareToReference(fields, s.reference)).toEqual([]);
    expect(fields.incoterm?.value).toBe('FOB');
    expect(fields.incotermPlace?.value).toBe('Port of Prony Bay, New Caledonia');
    expect(fields.originCountry?.value).toBe('New Caledonia');
    expect(prefillFor('purchase_contract', fields)).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
      originCountry: 'NC',
    });
  });

  it('AC7 a wrong incoterm on the specimen is reported', () => {
    const wrong = {
      ...fixtureResponse('purchase_contract'),
      incoterm: field('CIF'),
    } as DraftFields;
    const s = specimens.find((x) => x.id === 'Contract P118317')!;
    expect(compareToReference(wrong, s.reference)).toEqual(['incoterm: expected FOB, got CIF']);
  });
});

describe('AC6 confirming a purchase contract draft stores them on the contract', () => {
  let x: Awaited<ReturnType<typeof testApp>> & { cookie: string };
  beforeEach(async () => {
    const t = await testApp({
      fetch: fakeClaude(fixtureResponse('purchase_contract')),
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

  async function confirm(overrides: Record<string, unknown>, item: Record<string, unknown> = {}) {
    const form = new FormData();
    form.set('file', new File(['%PDF-1.7\nspecimen'], 'c.pdf', { type: 'application/pdf' }));
    form.set('kind', 'purchase_contract');
    const read = await call(x.app, x.env, 'POST', '/api/laimon/extract', {
      cookie: x.cookie,
      body: form,
    });
    const { draftId } = (await read.json()) as { draftId: string };
    const base: Record<string, unknown> = {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_glencore',
      ...overrides,
    };
    const items = (base.items as Record<string, unknown>[]).map((i) => ({ ...i, ...item }));
    const res = await call(x.app, x.env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie: x.cookie,
      body: { ...base, items },
    });
    return res;
  }

  it('AC6 the confirmed contract has the incoterm and the origin', async () => {
    const res = await confirm(
      {
        incoterm: 'FOB',
        incotermPlace: 'Port of Prony Bay, New Caledonia',
        incotermVersion: '2020',
      },
      { originCountry: 'NC', originText: 'New Caledonia' }
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const contract = (await (
      await call(x.app, x.env, 'GET', `/api/contracts/${id}`, { cookie: x.cookie })
    ).json()) as {
      incoterm: string;
      incotermPlace: string;
      incotermVersion: string;
      items: Record<string, unknown>[];
    };
    expect(contract).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
    });
    expect(contract.items[0]).toMatchObject({ originCountry: 'NC', originText: 'New Caledonia' });
  });

  it('AC6 an unknown incoterm is refused on confirm and the draft stays open', async () => {
    const res = await confirm({ incoterm: 'FOT' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/Incoterms 2020 rule/);
  });
});
