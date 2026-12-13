import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith, specimenQuality, type Setup } from '../../checks/test-support';
import { fixtureResponse } from '../../laimon/specimens';
import { call } from '../../test/context';
import { createFakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

let s: Setup;
let h: McpHarness;
let ann: string;

beforeEach(async () => {
  const provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
});

/** PC000001 as the story states it: 355 mt contained Ni, 20 % at the seller's option, delivery 2018-12-15. */
const contract = (extra: Record<string, unknown> = {}) => ({
  direction: 'purchase',
  partnerId: 'bp_glencore',
  externalNumber: 'P118317',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  postingDate: '2018-11-18',
  items: [
    {
      materialId: 'mat_m0001',
      quantity: '355',
      unit: 'mt',
      tolerancePct: '20',
      toleranceOption: 'seller',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      quality: specimenQuality,
      pricing: [
        {
          metalReferenceId: 'ref_lme_ni_cash',
          payablePct: '70',
          qpRule: 'month_average',
          qpOffset: 1,
        },
      ],
    },
  ],
  ...extra,
});

const create = async (extra: Record<string, unknown> = {}) => {
  const made = await h.callTool<{ id: string }>(ann, 'create_contract', {
    contract: contract(extra),
  });
  expect(made.isError, made.text).toBe(false);
  return made.data.id;
};

describe('Claude: contract type and the automatic call-off', () => {
  it('AC2 get_contract and list_contracts return the type and list_contracts filters on it', async () => {
    const spot = await create({ contractType: 'spot' });
    const term = await create({ contractType: 'term', externalNumber: 'P2' });
    const none = await create({ externalNumber: 'P3' });
    const all = await h.callTool<{ items: { id: string; contractType: string | null }[] }>(
      ann,
      'list_contracts',
      {}
    );
    const typeOf = (id: string) => all.data.items.find((c) => c.id === id)?.contractType;
    expect([typeOf(spot), typeOf(term), typeOf(none)]).toEqual(['spot', 'term', null]);
    const filtered = await h.callTool<{ items: { id: string }[] }>(ann, 'list_contracts', {
      contractType: 'spot',
    });
    expect(filtered.data.items.map((c) => c.id)).toEqual([spot]);
    const termOnly = await h.callTool<{ items: { id: string }[] }>(ann, 'list_contracts', {
      contractType: 'term',
    });
    expect(termOnly.data.items.map((c) => c.id)).toEqual([term]);
    expect((await h.callTool(ann, 'list_contracts', { contractType: 'frame' })).isError).toBe(true);
    const one = await h.callTool<{ contract: { contractType: string } }>(ann, 'get_contract', {
      contract: spot,
    });
    expect(one.data.contract.contractType).toBe('spot');
  });

  it('AC7 PC000001 set to spot gets call-off PC000001/01 (355 mt contained Ni, 20 % seller option, 2018-12-15) and create_delivery works under it', async () => {
    // The demo seed holds no contract: PC000001 is created here with the story's figures, then set to spot.
    const id = await create();
    const before = await h.callTool<{ callOffs: unknown[] }>(ann, 'get_contract', { contract: id });
    expect(before.data.callOffs).toHaveLength(0);
    // the contract screen's save (PUT /api/contracts/:id)
    const set = await call(s.t.app, s.t.env, 'PUT', `/api/contracts/${id}`, {
      cookie: s.cookie,
      body: contract({ contractType: 'spot' }),
    });
    expect(set.status).toBe(200);
    const after = await h.callTool<{
      contract: { number: string };
      callOffs: Record<string, unknown>[];
    }>(ann, 'get_contract', { contract: id });
    expect(after.data.contract.number).toBe('PC000001');
    expect(after.data.callOffs).toHaveLength(1);
    const callOff = after.data.callOffs[0]!;
    expect(callOff).toMatchObject({
      number: 'PC000001/01',
      automatic: true,
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      toleranceOption: 'seller',
      callOffDate: '2018-12-15',
    });
    const delivery = await h.callTool<{ id: string }>(ann, 'create_delivery', {
      delivery: { callOffId: callOff.id, deliveryDate: '2018-12-15', postingDate: '2018-12-15' },
    });
    expect(delivery.isError, delivery.text).toBe(false);
    // a manual call-off is refused with the automatic one named
    const manual = await h.callTool(ann, 'create_call_off', {
      callOff: {
        contractId: id,
        itemId: callOff.itemId,
        quantity: '10',
        unit: 'mt',
        callOffDate: '2018-12-16',
        postingDate: '2018-12-16',
      },
    });
    expect(manual.isError).toBe(true);
    expect(manual.text).toContain('PC000001/01');
  });

  it('AC3 the purchase contract kind reads the contract type with its instruction and keeps it null when unclear', async () => {
    const kinds = await h.callTool<{
      kinds: {
        id: string;
        instructions: string;
        fields: { name: string }[];
        readingRules?: unknown;
      }[];
    }>(ann, 'list_document_kinds');
    const kind = kinds.data.kinds.find((k) => k.id === 'purchase_contract')!;
    expect(kind.fields.map((f) => f.name)).toContain('contractType');
    const text = JSON.stringify(kind);
    expect(text).toMatch(
      /spot when the contract is one delivery or one shipment period with no call-off clause/
    );
    expect(text).toMatch(/term when it has call-offs or several shipments/);
    expect(text).toMatch(/leave contractType empty \(null\)/);
    const unclear = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
      kind: 'purchase_contract',
      fileName: 'p118317.pdf',
      fields: {
        ...fixtureResponse('purchase_contract'),
        contractType: {
          value: null,
          confidence: 0.2,
          evidence: 'No call-off clause, no single delivery date',
        },
      },
    });
    expect(unclear.isError, unclear.text).toBe(false);
    const row = await s.t.db.first<{ fields: Record<string, { value: string | null }> }>(
      'SELECT fields FROM extraction_drafts WHERE id = $1',
      [unclear.data.draftId]
    );
    expect(row?.fields.contractType?.value).toBeNull();
  });
});
