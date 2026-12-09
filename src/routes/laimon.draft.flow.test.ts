/**
 * The draft page end to end without a browser: a draft made through Claude (the MCP connector, no
 * Anthropic key), the PDF attached, then the page's own loader and action running against the real app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../checks/test-support';
import { prefillFor } from '../laimon/confirm-form';
import { fixtureResponse } from '../laimon/specimens';
import { call } from '../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import { harnessOn, type McpHarness } from '../mcp/test-support';
import { action, loader } from './laimon.draft';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  expect(s.t.env.ANTHROPIC_API_KEY).toBeUndefined();
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  // The browser's calls to /api go to the real app as the signed-in user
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

async function claudeDraft(kind: string): Promise<string> {
  const made = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
    kind,
    fileName: `${kind}.pdf`,
    fields: fixtureResponse(kind),
  });
  expect(made.isError, made.text).toBe(false);
  return made.data.draftId;
}

async function attachPdf(draftId: string): Promise<void> {
  const form = new FormData();
  form.set('file', new File(['%PDF-1.7\nspecimen'], 'P118317.pdf', { type: 'application/pdf' }));
  const res = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${draftId}/file`, {
    cookie: s.cookie,
    body: form,
  });
  expect(res.status).toBe(200);
}

const params = (draftId: string) => ({ draftId });
const submit = (draftId: string, entries: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(entries)) form.set(name, value);
  form.set('intent', 'confirm');
  const request = new Request(`http://localhost/laimon/drafts/${draftId}`, {
    method: 'POST',
    body: form,
  });
  return action({ request, params: params(draftId), context: {} } as never) as Promise<Response>;
};

describe('the specimen P118317 purchase contract, from Claude to the contract', () => {
  it('AC6: drafted through Claude, attached and confirmed from the screen: the contract exists with the PDF', async () => {
    const draftId = await claudeDraft('purchase_contract');
    // The page without a PDF: the form is there, but the draft cannot be confirmed yet
    const before = (await loader({ params: params(draftId) } as never)) as unknown as {
      draft: { hasFile: boolean };
    };
    expect(before.draft.hasFile).toBe(false);
    await attachPdf(draftId);

    // What the page loads: the draft, the vendor Laimon linked and the pickers
    const page = (await loader({ params: params(draftId) } as never)) as unknown as {
      draft: { hasFile: boolean; fields: Parameters<typeof prefillFor>[1] };
      options: {
        vendorMatch: { status: string; partner: { id: string } };
        materials: { id: string; name: string }[];
        references: { id: string }[];
      };
    };
    expect(page.draft.hasFile).toBe(true);
    expect(page.options.vendorMatch).toMatchObject({
      status: 'matched',
      partner: { id: 'bp_glencore' },
    });
    const material = page.options.materials.find(
      (m) => m.name === 'Intermediate Product of Nickel Metallurgy'
    );
    expect(material).toBeTruthy();

    // What the form starts with, plus what the user chooses: vendor, material, pricing
    const start = prefillFor('purchase_contract', page.draft.fields);
    expect(start).toMatchObject({ ourReference: 'P118317', quantity: '355', unit: 'mt' });
    const entries = {
      kind: 'purchase_contract',
      partnerId: page.options.vendorMatch.partner.id,
      ...start,
      postingDate: '2018-11-18',
      materialId: material!.id,
      'pricing.0.metalReferenceId': 'ref_lme_ni_cash',
      'pricing.0.payablePct': '75',
      'pricing.0.qpRule': 'first_n_business_days',
      'pricing.0.qpN': '10',
      'pricing.0.qpOffset': '1',
    };
    const done = await submit(draftId, entries);
    expect(done.status).toBe(302);
    const created = /^\/process\/purchasing\/contracts\/(.+)$/.exec(
      done.headers.get('Location') ?? ''
    );
    expect(created).not.toBeNull();
    const contractId = created![1]!;

    const contract = await s.t.db.first<{ ourReference: string; externalNumber: string }>(
      `SELECT our_reference AS "ourReference", external_number AS "externalNumber" FROM contracts WHERE id = $1`,
      [contractId]
    );
    expect(contract).toEqual({ ourReference: 'P118317', externalNumber: '54917731' });
    const item = await s.t.db.first<{ quantity: string; unit: string }>(
      `SELECT trim_scale(quantity)::text AS quantity, unit FROM contract_items WHERE contract_id = $1`,
      [contractId]
    );
    expect(item).toEqual({ quantity: '355', unit: 'mt' });
    const docs = await call(
      s.t.app,
      s.t.env,
      'GET',
      `/api/documents?objectType=contract&objectId=${contractId}`,
      { cookie: s.cookie }
    );
    const listed = (await docs.json()) as { documents: { filename: string }[] };
    expect(listed.documents.map((d) => d.filename)).toEqual(['purchase_contract.pdf']);
    const closed = await s.t.db.first<{ status: string; objectId: string }>(
      `SELECT status, object_id AS "objectId" FROM extraction_drafts WHERE id = $1`,
      [draftId]
    );
    expect(closed).toEqual({ status: 'confirmed', objectId: contractId });
  });

  it('AC4: a refused confirmation shows the server messages by field and creates nothing', async () => {
    const draftId = await claudeDraft('purchase_contract');
    await attachPdf(draftId);
    const start = prefillFor('purchase_contract', fixtureResponse('purchase_contract'));
    const result = (await submit(draftId, {
      kind: 'purchase_contract',
      ...start,
      endDate: '2018-01-01',
      postingDate: '2018-11-18',
      materialId: 'mat_nope',
    })) as unknown as { data: { errors: Record<string, string> }; init: { status: number } };
    expect(result.init.status).toBe(400);
    expect(result.data.errors.partnerId).toBeTruthy();
    // With a vendor chosen, the contract's own checks speak, each on its field
    const second = (await submit(draftId, {
      kind: 'purchase_contract',
      ...start,
      partnerId: 'bp_glencore',
      endDate: '2018-01-01',
      postingDate: '2018-11-18',
      materialId: '',
    })) as unknown as { data: { errors: Record<string, string> } };
    expect(second.data.errors.endDate).toBe('The end date is before the start');
    expect(second.data.errors['items.0.materialId']).toBe('Choose a material');
    const contracts = await s.t.db.first<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contracts WHERE our_reference = 'P118317'`
    );
    expect(contracts?.n).toBe(0);
    const open = await s.t.db.first<{ status: string }>(
      `SELECT status FROM extraction_drafts WHERE id = $1`,
      [draftId]
    );
    expect(open?.status).toBe('draft');
  });

  it('AC5: confirming a draft whose PDF is still missing is refused on the file, nothing is created', async () => {
    const draftId = await claudeDraft('purchase_contract');
    const start = prefillFor('purchase_contract', fixtureResponse('purchase_contract'));
    const result = (await submit(draftId, {
      kind: 'purchase_contract',
      ...start,
      partnerId: 'bp_glencore',
      postingDate: '2018-11-18',
      materialId: 'mat_m0001',
    })) as unknown as { data: { errors: Record<string, string> } };
    expect(result.data.errors.file).toBeTruthy();
    const none = await s.t.db.first<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contracts WHERE our_reference = 'P118317'`
    );
    expect(none?.n).toBe(0);
  });
});

describe('a proforma invoice drafted through Claude, confirmed from the screen', () => {
  it('AC2: the link is proposed from the draft, and AC3: confirming opens the contract with the invoice created', async () => {
    const specimen = await createSpecimen(s);
    await s.t.db.execute(
      "UPDATE contracts SET external_number = 'P118317', counterparty_reference = '54917731' WHERE id = $1",
      [specimen.contractId]
    );
    const draftId = await claudeDraft('proforma_invoice');
    await attachPdf(draftId);
    const page = (await loader({ params: params(draftId) } as never)) as unknown as {
      links: { status: string; contract: { id: string }; delivery: { id: string } };
    };
    expect(page.links).toMatchObject({
      status: 'proposed',
      contract: { id: specimen.contractId },
      delivery: { id: specimen.deliveryId },
    });
    const done = await submit(draftId, {
      kind: 'proforma_invoice',
      contractId: page.links.contract.id,
      deliveryId: page.links.delivery.id,
      ...prefillFor('proforma_invoice', fixtureResponse('proforma_invoice')),
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      'line.0.element': 'Ni',
      'line.0.assayPct': '100',
      'line.0.payablePct': '100',
      'line.0.metalPrice': '2185755.86',
    });
    expect(done.status).toBe(302);
    expect(done.headers.get('Location')).toBe(
      `/process/purchasing/contracts/${specimen.contractId}`
    );
    const invoice = await s.t.db.first<{ externalNumber: string }>(
      `SELECT external_number AS "externalNumber" FROM invoices WHERE contract_id = $1`,
      [specimen.contractId]
    );
    expect(invoice?.externalNumber).toBe('GLN-PI-2018-0412');
  });
});
