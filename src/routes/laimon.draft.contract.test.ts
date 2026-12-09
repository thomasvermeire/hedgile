/**
 * Confirming a purchase contract draft creates the contract with every value of the form: the Glencore
 * specimen drafted through Claude, attached, confirmed from the page's action, read back through the API.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppWith, type Setup } from '../checks/test-support';
import type { ContractDetail } from '../contracts/contracts';
import { prefillFor } from '../laimon/confirm-form';
import { fixtureResponse } from '../laimon/specimens';
import { harnessOn, type McpHarness } from '../mcp/test-support';
import { call } from '../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import { action } from './laimon.draft';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) =>
    s.t.app.request(
      `http://localhost${url}`,
      { ...init, headers: { ...(init.headers as Record<string, string>), Cookie: s.cookie } },
      s.t.env
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function attachedDraft(): Promise<string> {
  const made = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
    kind: 'purchase_contract',
    fileName: 'P118317.pdf',
    fields: fixtureResponse('purchase_contract'),
  });
  expect(made.isError, made.text).toBe(false);
  const form = new FormData();
  form.set('file', new File(['%PDF-1.7\nspecimen'], 'P118317.pdf', { type: 'application/pdf' }));
  const res = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${made.data.draftId}/file`, {
    cookie: s.cookie,
    body: form,
  });
  expect(res.status).toBe(200);
  return made.data.draftId;
}

const submit = (draftId: string, entries: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(entries)) form.set(name, value);
  form.set('intent', 'confirm');
  const request = new Request(`http://localhost/laimon/drafts/${draftId}`, {
    method: 'POST',
    body: form,
  });
  return action({ request, params: { draftId }, context: {} } as never) as Promise<Response>;
};

/** What the form holds for the specimen: the prefill plus what the user chooses and adds. */
function formEntries(over: Record<string, string> = {}): Record<string, string> {
  return {
    kind: 'purchase_contract',
    ...prefillFor('purchase_contract', fixtureResponse('purchase_contract')),
    partnerId: 'bp_glencore',
    postingDate: '2018-11-18',
    materialId: 'mat_m0001',
    toleranceOption: 'buyer',
    expectedShipmentMonth: '2018-11',
    paymentDaysProvisional: '5',
    paymentDaysFinal: '30',
    'charge.0.name': 'Shipping and handling',
    'charge.0.unitCost': '-80',
    'charge.0.unitBasis': 'WMT',
    'charge.0.currency': 'USD',
    'charge.1.name': 'Treatment',
    'charge.1.unitCost': '-35',
    'charge.1.unitBasis': 'WMT',
    'charge.1.currency': 'USD',
    'pricing.0.metalReferenceId': 'ref_lme_ni_cash',
    'pricing.0.metal': 'Nickel',
    'pricing.0.kind': 'final',
    'pricing.0.payablePct': '70',
    'pricing.0.qpRule': 'first_n_business_days',
    'pricing.0.qpN': '10',
    'pricing.0.qpOffset': '1',
    'pricing.1.metalReferenceId': 'ref_lme_ni_cash',
    'pricing.1.metal': 'Nickel',
    'pricing.1.kind': 'provisional',
    'pricing.1.payablePct': '70',
    'pricing.1.qpRule': 'first_n_business_days',
    'pricing.1.qpN': '10',
    'pricing.1.qpOffset': '0',
    'pricing.2.metalReferenceId': 'ref_mb_co_mbll',
    'pricing.2.metal': 'Cobalt',
    'pricing.2.kind': 'final',
    'pricing.2.payablePct': '46',
    'pricing.2.qpRule': 'first_n_business_days',
    'pricing.2.qpN': '4',
    'pricing.2.qpOffset': '1',
    'analysis.0.element': 'H2O',
    'analysis.0.min': '40',
    'analysis.0.max': '50',
    'analysis.1.element': 'Ni',
    'analysis.1.min': '38',
    'analysis.1.max': '42',
    ...over,
  };
}

async function contractOf(response: Response): Promise<ContractDetail> {
  expect(response.status).toBe(302);
  const id = /^\/process\/purchasing\/contracts\/(.+)$/.exec(
    response.headers.get('Location') ?? ''
  )?.[1];
  expect(id).toBeTruthy();
  const res = await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}`, { cookie: s.cookie });
  return (await res.json()) as ContractDetail;
}

describe('confirming a purchase contract draft', () => {
  it('AC3: the contract has every value of the form: numbers, dates, quantity, terms, charges, pricing lines and limits', async () => {
    const draftId = await attachedDraft();
    const contract = await contractOf(await submit(draftId, formEntries()));
    expect(contract).toMatchObject({
      direction: 'purchase',
      partnerId: 'bp_glencore',
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      expectedDeliveryMonth: '2018-12',
      expectedShipmentMonth: '2018-11',
      provisionalPct: '90',
      paymentDaysProvisional: 5,
      paymentDaysFinal: 30,
      currency: 'USD',
    });
    expect(contract.charges.map((c) => [c.description, c.amountPerWmt])).toEqual([
      ['Shipping and handling', '80'],
      ['Treatment', '35'],
    ]);
    const item = contract.items[0]!;
    expect(item).toMatchObject({
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      toleranceOption: 'buyer',
    });
    expect(
      item.pricing.map((p) => [p.metal, p.kind, p.payablePct, p.qpRule, p.qpN, p.qpOffset])
    ).toEqual([
      ['Nickel', 'final', '70', 'first_n_business_days', 10, 1],
      ['Nickel', 'provisional', '70', 'first_n_business_days', 10, 0],
      ['Cobalt', 'final', '46', 'first_n_business_days', 4, 1],
    ]);
    const limits = item.quality.map((q) => [q.element, q.minPct ?? null, q.maxPct ?? null]);
    expect(limits).toEqual(
      expect.arrayContaining([
        ['H2O', '40', '50'],
        ['Ni', '38', '42'],
      ])
    );
  });

  it('linking: a document printing P118317 links to the contract, whichever of the two numbers holds it', async () => {
    const draftId = await attachedDraft();
    const contract = await contractOf(await submit(draftId, formEntries()));
    // A final invoice naming P118317 finds the contract by our number (stored in our_reference)
    const { proposeLinks } = await import('../linking/linking.server');
    const tenant = {
      db: s.t.db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'admin' as const,
    };
    const byOurs = await proposeLinks(tenant, {
      kind: 'final_invoice',
      partnerName: 'Glencore International AG',
      contractReference: 'p118317',
    });
    expect(byOurs.status === 'proposed' ? byOurs.contract.id : null).toBe(contract.id);
    expect(byOurs.reasons.join(' ')).toMatch(/our contract number/);
    const byTheirs = await proposeLinks(tenant, {
      kind: 'final_invoice',
      partnerName: 'Glencore International AG',
      contractReference: '54917731',
    });
    expect(byTheirs.status === 'proposed' ? byTheirs.contract.id : null).toBe(contract.id);
  });

  it('refusal: a pricing line list without a final line for a metal is refused on the pricing, nothing is created', async () => {
    const draftId = await attachedDraft();
    const result = (await submit(
      draftId,
      formEntries({ 'pricing.2.kind': 'provisional' })
    )) as unknown as { data: { errors: Record<string, string> } };
    expect(result.data.errors.pricing ?? result.data.errors['items.0.pricing']).toMatch(
      /Each metal needs a final pricing line.*Cobalt/
    );
    const n = await s.t.db.first<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contracts WHERE our_reference = 'P118317'`
    );
    expect(n?.n).toBe(0);
  });

  it('refusal: a charge the contract cannot store yet (an addition, another basis) is refused on its line', async () => {
    const draftId = await attachedDraft();
    const result = (await submit(
      draftId,
      formEntries({ 'charge.0.unitCost': '80', 'charge.1.unitBasis': 'DMT' })
    )) as unknown as { data: { errors: Record<string, string> } };
    expect(result.data.errors['charges.0.unitCost']).toMatch(/negative/);
  });
});
