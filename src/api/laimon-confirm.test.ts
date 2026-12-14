/**
 * Confirming what Laimon read, for every extraction kind: contract, proforma and final invoice, certificate of
 * inspection and of analysis. Claude is faked with the specimen answers; everything else is the real app.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { sampleContract, sampleContractConfirmBody } from '../contracts/test-support';
import { confirmBody } from '../laimon/confirm-form';
import { parsePricingLines } from '../laimon/contract-draft';
import { fixtureResponse } from '../laimon/specimens';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

interface Ctx {
  app: Awaited<ReturnType<typeof testApp>>['app'];
  env: Env;
  db: TestDb;
  cookie: string;
}

let kindToRead = 'purchase_contract';
const fakeClaude: typeof fetch = async () =>
  new Response(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-5',
      content: [{ type: 'text', text: JSON.stringify(fixtureResponse(kindToRead)) }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe('confirming Laimon drafts', () => {
  let x: Ctx;
  let contractId: string;
  let deliveryId: string;
  const post = (path: string, body: unknown, cookie = x.cookie) =>
    call(x.app, x.env, 'POST', path, { cookie, body });
  const get = (path: string, cookie = x.cookie) => call(x.app, x.env, 'GET', path, { cookie });

  /** Upload a PDF of this specimen kind; Laimon (faked) reads it into a draft. */
  async function draftOf(kind: string): Promise<string> {
    kindToRead = kind;
    const form = new FormData();
    form.set('file', new File(['%PDF-1.7\nspecimen'], `${kind}.pdf`, { type: 'application/pdf' }));
    form.set('kind', kind);
    const res = await call(x.app, x.env, 'POST', '/api/laimon/extract', {
      cookie: x.cookie,
      body: form,
    });
    expect(res.status).toBe(201);
    return (await json<{ draftId: string }>(res)).draftId;
  }

  const invoiceBody = (total: string, extra: Record<string, unknown> = {}) => ({
    contractId,
    deliveryId,
    invoiceDate: '2018-12-20',
    nww: '2000',
    ndw: '1000',
    lines: [{ element: 'Ni', assayPct: '100', payablePct: '100', metalPrice: total }],
    charges: [],
    fixedCosts: '0',
    freightReimbursement: '0',
    ...extra,
  });

  beforeEach(async () => {
    const t = await testApp({ fetch: fakeClaude, env: { ANTHROPIC_API_KEY: 'sk-test' } });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    await runSqlFile(t.db, 'db/reset-demo.sql');
    x = { ...t, cookie: await signedInCookie(t.env, 'u1', 'org_hedgile') };
    const created = async (path: string, body: unknown): Promise<string> => {
      const res = await post(path, body);
      if (res.status !== 201) throw new Error(`${path}: ${await res.text()}`);
      return (await json<{ id: string }>(res)).id;
    };
    contractId = await created(
      '/api/contracts',
      sampleContract({ externalNumber: 'P118317', counterpartyReference: '54917731' })
    );
    const detail = await json<{ items: { id: string }[] }>(
      await get(`/api/contracts/${contractId}`)
    );
    const callOffId = await created('/api/call-offs', {
      contractId,
      itemId: detail.items[0]?.id,
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2018-12-01',
    });
    deliveryId = await created('/api/deliveries', { callOffId, deliveryDate: '2018-12-13' });
    for (const nww of ['50000', '20000']) {
      await created('/api/lots', { deliveryId, nww, h2oPct: '46', deliveryDate: '2018-12-13' });
    }
  });

  it('AC4 confirming a purchase contract draft of type spot creates the contract and its automatic call-off', async () => {
    const draftId = await draftOf('purchase_contract');
    const body = { ...sampleContractConfirmBody(), partnerId: 'bp_glencore', contractType: 'spot' };
    const res = await post(`/api/laimon/drafts/${draftId}/confirm`, body);
    expect(res.status).toBe(201);
    const done = await json<{ id: string }>(res);
    const contract = await json<{ contractType: string }>(await get(`/api/contracts/${done.id}`));
    expect(contract.contractType).toBe('spot');
    const { callOffs } = await json<{
      callOffs: { number: string; automatic: boolean; callOffDate: string }[];
    }>(await get(`/api/call-offs?contractId=${done.id}`));
    expect(callOffs).toHaveLength(1);
    expect(callOffs[0]).toMatchObject({ number: 'PC000002/01', automatic: true });
    // a draft confirmed without a type leaves it null and makes no call-off
    const second = await draftOf('purchase_contract');
    const plain = await post(`/api/laimon/drafts/${second}/confirm`, {
      ...sampleContractConfirmBody(),
      partnerId: 'bp_glencore',
    });
    const other = await json<{ id: string }>(plain);
    expect(
      (await json<{ contractType: string | null }>(await get(`/api/contracts/${other.id}`)))
        .contractType
    ).toBeNull();
    const none = await json<{ callOffs: unknown[] }>(
      await get(`/api/call-offs?contractId=${other.id}`)
    );
    expect(none.callOffs).toHaveLength(0);
  });

  it('AC1 AC3 confirming the P118317 draft keeps the cobalt final line as month_average of April 2019', async () => {
    // Bug 6b1f1136: "Metal Bulletin Low Grade Low (MBLL) | final | 46 | month_average |  |  | 2019-04" was
    // stored as fixed_month 2019-04 in the pricing conditions and the pricing lines.
    const read = parsePricingLines(
      'LME Nickel Cash Settlement | final | 70 | month_average |  | 1 | holding_title_certificate\n' +
        'Metal Bulletin Low Grade Low (MBLL) | final | 46 | month_average |  |  | 2019-04'
    );
    expect(read.unreadable).toEqual([]);
    const form = new FormData();
    form.set('partnerId', 'bp_glencore');
    const refs = ['ref_lme_ni_cash', 'ref_mb_co_mbll'];
    const metals = ['Nickel', 'Cobalt'];
    read.lines.forEach((line, n) => {
      form.set(`pricing.${n}.metalReferenceId`, refs[n] ?? '');
      form.set(`pricing.${n}.metal`, metals[n] ?? '');
      for (const field of [
        'kind',
        'payablePct',
        'qpRule',
        'qpN',
        'qpOffset',
        'qpMonth',
        'qpEvent',
      ] as const) {
        form.set(`pricing.${n}.${field}`, line[field]);
      }
    });
    const built = confirmBody('purchase_contract', form);
    if (!built.ok) throw new Error(JSON.stringify(built.errors));
    const items = built.body.items as { pricing: unknown }[];
    const draftId = await draftOf('purchase_contract');
    const sample = sampleContractConfirmBody();
    const [item] = sample.items as Record<string, unknown>[];
    const res = await post(`/api/laimon/drafts/${draftId}/confirm`, {
      ...sample,
      partnerId: 'bp_glencore',
      items: [{ ...item, pricing: items[0]?.pricing }],
    });
    expect(res.status).toBe(201);
    const done = await json<{ id: string }>(res);
    const contract = await json<{
      items: {
        pricing: { metal: string; kind: string; qpRule: string; qpMonth: string | null }[];
      }[];
    }>(await get(`/api/contracts/${done.id}`));
    const cobalt = (rows: { metal: string; kind: string }[]) =>
      rows.find((r) => r.metal === 'Cobalt' && r.kind === 'final');
    expect(cobalt(contract.items[0]?.pricing ?? [])).toMatchObject({
      qpRule: 'month_average',
      qpMonth: '2019-04',
    });
    const lines = await x.db.query<{ qp_rule: string; qp_month: string | null; qp_start: string }>(
      `SELECT qp_rule, qp_month, qp_start FROM pricing_lines
        WHERE contract_id = $1 AND metal = 'Cobalt' AND kind = 'final'`,
      [done.id]
    );
    expect(lines).toEqual([
      { qp_rule: 'month_average', qp_month: '2019-04', qp_start: '2019-04-01' },
    ]);
    // AC2: nothing on this contract became fixed_month
    const fixed = await x.db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM contract_pricing_conditions pc JOIN contract_items i ON i.id = pc.item_id
        WHERE i.contract_id = $1 AND pc.qp_rule = 'fixed_month'`,
      [done.id]
    );
    expect(fixed[0]?.n).toBe(0);
  });

  it('a purchase contract draft becomes a contract with the PDF attached and the confirmation in the audit trail', async () => {
    const draftId = await draftOf('purchase_contract');
    const body = { ...sampleContractConfirmBody(), partnerId: 'bp_glencore' };
    const res = await post(`/api/laimon/drafts/${draftId}/confirm`, body);
    expect(res.status).toBe(201);
    const done = await json<{ id: string; objectType: string; redirectTo: string }>(res);
    expect(done.objectType).toBe('contract');
    expect(done.redirectTo).toBe(`/process/purchasing/contracts/${done.id}`);
    // Left out by the user: taken from what Laimon read
    const contract = await json<{
      number: string;
      ourReference: string;
      externalNumber: string;
      partnerName: string;
    }>(await get(`/api/contracts/${done.id}`));
    // P118317 is our number (YOUR REFERENCE NO), 54917731 theirs (SALES CONTRACT NO)
    expect(contract).toMatchObject({
      number: 'PC000002',
      ourReference: 'P118317',
      externalNumber: '54917731',
    });
    const docs = await json<{ documents: { filename: string }[] }>(
      await get(`/api/documents?objectType=contract&objectId=${done.id}`)
    );
    expect(docs.documents.map((d) => d.filename)).toEqual(['purchase_contract.pdf']);
    const audit = await x.db.first<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_log WHERE action = 'laimon.confirmed' AND object_id = $1",
      [done.id]
    );
    expect(audit?.details).toMatchObject({
      draftId,
      kind: 'purchase_contract',
      partner: {
        chosenPartnerId: 'bp_glencore',
        matched: 'matched',
        matchedPartnerId: 'bp_glencore',
      },
    });
    const page = await json<{ draft: { status: string; objectId: string } }>(
      await get(`/api/laimon/drafts/${draftId}`)
    );
    expect(page.draft).toMatchObject({ status: 'confirmed', objectId: done.id });
    // Twice makes no second contract: the answer is the contract already made (bug 6b1f1132, AC3);
    // a customer is not a vendor
    const twice = await post(`/api/laimon/drafts/${draftId}/confirm`, body);
    expect(twice.status).toBe(200);
    expect(await json<{ id: string; alreadyConfirmed: boolean }>(twice)).toMatchObject({
      id: done.id,
      alreadyConfirmed: true,
    });
    const second = await draftOf('purchase_contract');
    const wrong = await post(`/api/laimon/drafts/${second}/confirm`, {
      ...body,
      partnerId: 'bp_traxys_fe',
    });
    expect(wrong.status).toBe(400);
    // A refused confirmation leaves the draft open
    expect(
      (await json<{ draft: { status: string } }>(await get(`/api/laimon/drafts/${second}`))).draft
        .status
    ).toBe('draft');
  });

  it('proforma invoice, certificates and final invoice: linked, confirmed, settled (the H3, H5 and H6 flow)', async () => {
    // H3: GLN-PI-2018-0412 is proposed against P118317 and its delivery
    const pi = await draftOf('proforma_invoice');
    const links = await json<{
      result: {
        status: string;
        contract: { id: string };
        delivery: { id: string };
        reasons: string[];
      };
    }>(await get(`/api/laimon/drafts/${pi}/links`));
    expect(links.result).toMatchObject({
      status: 'proposed',
      contract: { id: contractId },
      delivery: { id: deliveryId },
    });
    expect(links.result.reasons.join(' ')).toContain('54917731');
    const piDone = await post(
      `/api/laimon/drafts/${pi}/confirm`,
      invoiceBody('2185755.86', { postingDate: '2018-12-20' })
    );
    expect(piDone.status).toBe(201);
    const piBody = await json<{ id: string; matchesDocument: Record<string, boolean> }>(piDone);
    expect(piBody.matchesDocument).toEqual({ total: true, amountDue: true });
    const piInvoice = await json<{ externalNumber: string; amountDue: string }>(
      await get(`/api/invoices/${piBody.id}`)
    );
    expect(piInvoice).toMatchObject({
      externalNumber: 'GLN-PI-2018-0412',
      amountDue: '1967180.27',
    });

    // H5: CoI MM/52651, then CoA GLN-COA-2019-0052 on the same inspection
    const coi = await draftOf('certificate_of_inspection');
    const coiLinks = await json<{ result: { status: string; delivery: { id: string } } }>(
      await get(`/api/laimon/drafts/${coi}/links`)
    );
    expect(coiLinks.result).toMatchObject({ status: 'proposed', delivery: { id: deliveryId } });
    const coiDone = await post(`/api/laimon/drafts/${coi}/confirm`, {
      deliveryId,
      issuer: 'Alex Stewart',
      issuedDate: '2018-12-20',
      postingDate: '2018-12-20',
    });
    expect(coiDone.status).toBe(201);
    const coa = await draftOf('certificate_of_analysis');
    // The specimen has 20 lots, the delivery 2: Laimon's lots do not fit, nothing is written
    const tooMany = await post(`/api/laimon/drafts/${coa}/confirm`, {
      deliveryId,
      issuer: 'Glencore',
      issuedDate: '2019-01-10',
      stageId: 'qs_fa',
    });
    expect(tooMany.status).toBe(400);
    expect(JSON.stringify(await tooMany.json())).toContain('is not a lot of delivery');
    const analyses = async () => json<{ analyses: unknown[] }>(await get('/api/analyses'));
    expect((await analyses()).analyses).toHaveLength(0);
    const coaDone = await post(`/api/laimon/drafts/${coa}/confirm`, {
      deliveryId,
      issuer: 'Glencore',
      issuedDate: '2019-01-10',
      stageId: 'qs_fa',
      lots: [
        { lotNo: 1, elements: [{ element: 'Ni', percentage: '38.26' }] },
        { lotNo: 2, elements: [{ element: 'Ni', percentage: '38.26' }] },
      ],
    });
    expect(coaDone.status).toBe(201);
    expect((await analyses()).analyses).toHaveLength(2);
    const certificates = await json<{
      certificates: { kind: string; externalNumber: string; inspectionLotNumber: string }[];
    }>(await get(`/api/certificates?contractId=${contractId}`));
    expect(certificates.certificates.map((c) => `${c.kind} ${c.externalNumber}`)).toEqual([
      'COI MM/52651',
      'COI MM/52651',
      'COA GLN-COA-2019-0052',
      'COA GLN-COA-2019-0052',
    ]);
    expect(new Set(certificates.certificates.map((c) => c.inspectionLotNumber)).size).toBe(1);
    const docs = await json<{ documents: { filename: string }[] }>(
      await get(`/api/documents?objectType=delivery&objectId=${deliveryId}`)
    );
    expect(docs.documents.map((d) => d.filename).sort()).toEqual([
      'certificate_of_analysis.pdf',
      'certificate_of_inspection.pdf',
    ]);

    // H6: GLN-FI-2019-0187 settles GLN-PI-2018-0412
    const fi = await draftOf('final_invoice');
    const fiLinks = await json<{
      result: { status: string; settles: { id: string }; delivery: { id: string } };
    }>(await get(`/api/laimon/drafts/${fi}/links`));
    expect(fiLinks.result).toMatchObject({
      status: 'proposed',
      settles: { id: piBody.id },
      delivery: { id: deliveryId },
    });
    const fiDone = await post(
      `/api/laimon/drafts/${fi}/confirm`,
      invoiceBody('3084961.91', { settlesInvoiceId: piBody.id, invoiceDate: '2019-07-08' })
    );
    expect(fiDone.status).toBe(201);
    const fiBody = await json<{ id: string; matchesDocument: Record<string, boolean> }>(fiDone);
    expect(fiBody.matchesDocument).toEqual({ total: true, amountDue: true });
    expect(await json(await get(`/api/invoices/${fiBody.id}`))).toMatchObject({
      kind: 'final',
      total: '3084961.91',
      provisionalPaid: '1967180.27',
      amountDue: '1117781.64',
      settlesInvoiceId: piBody.id,
    });
    const audit = await x.db.first<{ details: { link: { agreed: boolean }; kind: string } }>(
      "SELECT details FROM audit_log WHERE action = 'laimon.confirmed' AND object_id = $1",
      [fiBody.id]
    );
    expect(audit?.details.kind).toBe('final_invoice');
    expect(audit?.details.link.agreed).toBe(true);
  });

  it('AC2 a provisional_invoice draft is linked by our contract number and confirmed as a provisional invoice', async () => {
    await x.db.execute(
      "UPDATE contracts SET our_reference = 'P118317', external_number = '54917731' WHERE id = $1",
      [contractId]
    );
    const draftId = await draftOf('provisional_invoice');
    const page = await json<{ draft: { kind: string; fields: Record<string, { value: string }> } }>(
      await get(`/api/laimon/drafts/${draftId}`)
    );
    expect(page.draft.kind).toBe('provisional_invoice');
    expect(page.draft.fields.dueDate?.value).toBe('2018-12-25');
    expect(page.draft.fields.pricingMonth?.value).toBe('2018-12');
    expect(page.draft.fields.incoterm?.value).toBe('FOB Port of Prony Bay, New Caledonia');
    const links = await json<{
      result: { status: string; contract: { id: string }; reasons: string[] };
    }>(await get(`/api/laimon/drafts/${draftId}/links`));
    expect(links.result).toMatchObject({ status: 'proposed', contract: { id: contractId } });
    expect(links.result.reasons.join(' ')).toContain('our contract number');
    // The printed figures come from the draft (story 6b1d7e71); the form sends the link and the header.
    const done = await post(`/api/laimon/drafts/${draftId}/confirm`, {
      contractId,
      deliveryChoice: 'existing',
      deliveryId,
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
    });
    expect(done.status).toBe(201);
    const invoice = await json<{ id: string }>(done);
    expect(
      await json<{ kind: string; externalNumber: string; deliveryId: string; total: string }>(
        await get(`/api/invoices/${invoice.id}`)
      )
    ).toMatchObject({
      kind: 'provisional',
      externalNumber: 'GLN-PI-2018-0412',
      deliveryId,
      total: '2185755.86',
    });
  });

  it('asks instead of proposing when the document names no known contract', async () => {
    const pi = await draftOf('proforma_invoice');
    await x.db.execute('UPDATE contracts SET external_number = NULL WHERE id = $1', [contractId]);
    const links = await json<{
      result: {
        status: string;
        asking: string;
        openContracts: { id: string }[];
        openDeliveries: { id: string }[];
      };
    }>(await get(`/api/laimon/drafts/${pi}/links?partnerId=bp_glencore`));
    expect(links.result).toMatchObject({ status: 'ask', asking: 'contract' });
    expect(links.result.openContracts.map((c) => c.id)).toEqual([contractId]);
    expect(links.result.openDeliveries.map((d) => d.id)).toEqual([deliveryId]);
    // The user's answer settles it
    const answered = await json<{ result: { status: string } }>(
      await get(`/api/laimon/drafts/${pi}/links?contractId=${contractId}`)
    );
    expect(answered.result.status).toBe('proposed');
  });

  it('refuses drafts of other organisations, of other kinds and bodies that do not fit', async () => {
    const pi = await draftOf('proforma_invoice');
    await seedOrgWithUser(x.db, { orgId: 'org_b', orgName: 'B', userId: 'u2', email: 'b@x.test' });
    const other = await signedInCookie(x.env, 'u2', 'org_b');
    expect((await get(`/api/laimon/drafts/${pi}/links`, other)).status).toBe(404);
    expect((await post(`/api/laimon/drafts/${pi}/confirm`, invoiceBody('1'), other)).status).toBe(
      404
    );
    // A draft that fails to confirm stays open
    expect(
      (await post(`/api/laimon/drafts/${pi}/confirm`, { contractId: 'con_nope' })).status
    ).toBe(400);
    expect(
      (await post(`/api/laimon/drafts/${pi}/confirm`, invoiceBody('1', { contractId: 'con_nope' })))
        .status
    ).toBe(400);
    expect(
      (await json<{ draft: { status: string } }>(await get(`/api/laimon/drafts/${pi}`))).draft
        .status
    ).toBe('draft');
    // A company draft has no links
    kindToRead = 'company';
    const form = new FormData();
    form.set('file', new File(['%PDF-1.7\nx'], 'c.pdf', { type: 'application/pdf' }));
    const company = await json<{ draftId: string }>(
      await call(x.app, x.env, 'POST', '/api/laimon/extract', { cookie: x.cookie, body: form })
    );
    expect((await get(`/api/laimon/drafts/${company.draftId}/links`)).status).toBe(404);
  });
});
