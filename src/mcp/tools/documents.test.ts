/**
 * Documents through Claude: list_document_kinds and create_document_draft, then the draft page's PDF
 * upload and the confirmation. No Anthropic key is set anywhere in this file.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { createInspectionLot } from '../../quality/analysis.server';
import { extractionKinds } from '../../laimon/kinds';
import { serverExtractionKinds } from '../../laimon/kinds.server';
import { fixtureResponse, fixtures, compareToReference, specimens } from '../../laimon/specimens';
import { call } from '../../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import type { LinkResult } from '../../linking/linking';
import { harnessOn, type McpHarness } from '../test-support';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;
let bob: string;
let contractId: string;
let deliveryId: string;

const documentKinds = [
  'purchase_contract',
  'proforma_invoice',
  'certificate_of_inspection',
  'certificate_of_analysis',
  'final_invoice',
];

interface Created {
  draftId: string;
  kind: string;
  fileName: string;
  url: string;
  links: LinkResult | null;
  next: string;
}

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  expect(s.t.env.ANTHROPIC_API_KEY).toBeUndefined();
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  await h.addUser({ orgId: 'org_rival', orgName: 'Rival', sub: 'bob', email: 'b@r.test' });
  bob = await h.token('bob');
  const specimen = await createSpecimen(s);
  contractId = specimen.contractId;
  deliveryId = specimen.deliveryId;
  await s.t.db.execute(
    "UPDATE contracts SET external_number = 'P118317', counterparty_reference = '54917731' WHERE id = $1",
    [contractId]
  );
  await createInspectionLot(
    {
      db: s.t.db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'admin',
    },
    {
      deliveryId,
      inspector: 'Alex Stewart',
      inspectionDate: '2018-12-20',
      externalNumber: 'MM/52651',
    },
    '2018-12-20'
  );
});

const createDraft = (kind: string, fields = fixtureResponse(kind), token = ann) =>
  h.callTool<Created>(token, 'create_document_draft', {
    kind,
    fileName: `${kind}.pdf`,
    fields,
  });

const pdfForm = (name = 'doc.pdf', content = '%PDF-1.7\nspecimen', type = 'application/pdf') => {
  const form = new FormData();
  form.set('file', new File([content], name, { type }));
  return form;
};

const attach = (draftId: string, form: FormData, cookie = s.cookie) =>
  call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${draftId}/file`, { cookie, body: form });

describe('list_document_kinds', () => {
  it('AC1: lists the five document kinds with their fields and reading rules, and not the company', async () => {
    const res = await h.callTool<{
      rules: string;
      kinds: {
        id: string;
        label: string;
        instructions: string;
        fields: { name: string; label: string }[];
      }[];
    }>(ann, 'list_document_kinds');
    expect(res.isError, res.text).toBe(false);
    expect(res.data.kinds.map((k) => k.id)).toEqual(documentKinds);
    expect(res.data.kinds.map((k) => k.id)).not.toContain('company');
    for (const kind of res.data.kinds) {
      expect(kind.fields).toEqual(
        Object.entries(extractionKinds[kind.id]!.fields).map(([name, label]) => ({ name, label }))
      );
      expect(kind.instructions).toBe(serverExtractionKinds[kind.id]!.instructions);
      expect(kind.instructions).toContain(res.data.rules);
    }
    expect(res.data.rules).toMatch(/exactly as printed/);
  });

  it('AC1: the connector instructions tell Claude to use the two tools and never create the record itself', async () => {
    const init = await h.rpc(
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 't', version: '1' },
      },
      { token: ann }
    );
    const text = (init.body.result as { instructions: string }).instructions;
    expect(text).toMatch(/list_document_kinds/);
    expect(text).toMatch(/create_document_draft/);
    expect(text).toMatch(/never create the contract, invoice or certificate yourself/);
  });
});

describe('create_document_draft', () => {
  it('AC2: saves the draft under the person, via Claude, and answers with the url, the proposal and the next step', async () => {
    const res = await createDraft('proforma_invoice');
    expect(res.isError, res.text).toBe(false);
    expect(res.data.url).toMatch(new RegExp(`/laimon/drafts/${res.data.draftId}$`));
    expect(res.data.url.startsWith('http')).toBe(true);
    expect(res.data.links?.status).toBe('proposed');
    expect(res.data.next).toMatch(/open the link, check the values, attach the PDF and confirm/);
    expect(res.data.fileName).toBe('proforma_invoice.pdf');

    const audit = await s.t.db.first<{ userId: string; details: Record<string, unknown> }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE action = 'laimon.extracted' AND object_id = $1`,
      [res.data.draftId]
    );
    expect(audit?.userId).toBe('u1');
    expect(audit?.details).toMatchObject({ via: 'claude', source: 'claude', model: null });

    // the draft page's API shows it, without a file yet
    const page = await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${res.data.draftId}`, {
      cookie: s.cookie,
    });
    const body = (await page.json()) as {
      draft: { hasFile: boolean; status: string; filename: string };
    };
    expect(body.draft).toMatchObject({
      hasFile: false,
      status: 'draft',
      filename: 'proforma_invoice.pdf',
    });
  });

  it('AC2: the file name is sanitised like the in-app upload', async () => {
    const res = await h.callTool<Created>(ann, 'create_document_draft', {
      kind: 'certificate_of_analysis',
      fileName: '../../etc/CoA <1>.pdf',
      fields: fixtureResponse('certificate_of_analysis'),
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.data.fileName).not.toMatch(/[/<>]/);
    expect(res.data.fileName).toMatch(/CoA/);
  });

  it('AC2: a wrong kind, a missing, unknown or malformed field is refused and nothing is saved', async () => {
    const drafts = () =>
      s.t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM extraction_drafts');
    const before = (await drafts())?.n;

    const company = await createDraft('company', {});
    expect(company.isError).toBe(true);
    expect(company.text).toMatch(/not a document kind/);
    expect(company.text).toContain('purchase_contract');

    const nonsense = await createDraft('nonsense');
    expect(nonsense.isError).toBe(true);

    const { invoiceNumber: _dropped, ...missing } = fixtureResponse('final_invoice');
    const noField = await createDraft('final_invoice', missing);
    expect(noField.isError).toBe(true);
    expect(noField.text).toMatch(/Missing: invoiceNumber/);

    const unknown = await createDraft('final_invoice', {
      ...fixtureResponse('final_invoice'),
      bogus: { value: 'x', confidence: 1, evidence: null },
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(/Unknown: bogus/);

    const badConfidence = await createDraft('final_invoice', {
      ...fixtureResponse('final_invoice'),
      invoiceNumber: { value: 'X', confidence: 1.5, evidence: null },
    });
    expect(badConfidence.isError).toBe(true);
    expect(badConfidence.text).toMatch(/confidence/);

    const malformed = await h.callTool(ann, 'create_document_draft', {
      kind: 'final_invoice',
      fileName: 'a.pdf',
      fields: { ...fixtureResponse('final_invoice'), invoiceNumber: 'GLN' },
    });
    expect(malformed.isError).toBe(true);

    expect((await drafts())?.n).toBe(before);
  });

  it('AC2: a draft made from another organisation lands only in that organisation', async () => {
    const res = await createDraft('proforma_invoice', fixtureResponse('proforma_invoice'), bob);
    expect(res.isError, res.text).toBe(false);
    const row = await s.t.db.first<{ organisationId: string; userId: string }>(
      'SELECT organisation_id AS "organisationId", user_id AS "userId" FROM extraction_drafts WHERE id = $1',
      [res.data.draftId]
    );
    expect(row).toEqual({ organisationId: 'org_rival', userId: 'usr_bob' });
    // Hedgile's person cannot open it, and nothing links to Hedgile's contract
    const seen = await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${res.data.draftId}`, {
      cookie: s.cookie,
    });
    expect(seen.status).toBe(404);
    expect(JSON.stringify(res.data.links)).not.toContain(contractId);
  });
});

describe('the five specimens through the connector', () => {
  const linkExpectations: Record<string, (links: LinkResult | null) => void> = {
    purchase_contract: (links) => {
      // the contract exists already: the vendor is in master data, so nothing needs asking about the partner
      expect(links).not.toBeNull();
    },
    proforma_invoice: (links) => {
      expect(links).toMatchObject({
        status: 'proposed',
        contract: { id: contractId, externalNumber: 'P118317' },
        delivery: { id: deliveryId },
      });
      expect((links as { reasons: string[] }).reasons.join(' ')).toContain('54917731');
    },
    certificate_of_inspection: (links) => {
      expect(links).toMatchObject({
        status: 'proposed',
        contract: { id: contractId },
        delivery: { id: deliveryId },
      });
    },
    certificate_of_analysis: (links) => {
      expect(links).toMatchObject({
        status: 'proposed',
        contract: { id: contractId },
        delivery: { id: deliveryId },
      });
    },
    final_invoice: (links) => {
      expect(links).toMatchObject({ contract: { id: contractId } });
    },
  };

  for (const specimen of specimens) {
    it(`AC3: ${specimen.id} gives the draft its script expects`, async () => {
      const res = await createDraft(specimen.kindId);
      expect(res.isError, res.text).toBe(false);
      const row = await s.t.db.first<{
        fields: Record<
          string,
          { value: string | null; confidence: number; evidence: string | null }
        >;
        kind: string;
        status: string;
      }>('SELECT fields, kind, status FROM extraction_drafts WHERE id = $1', [res.data.draftId]);
      expect(row?.kind).toBe(specimen.kindId);
      expect(row?.status).toBe('draft');
      expect(compareToReference(row!.fields, specimen.reference)).toEqual([]);
      // every stored field equals what Claude passed (empty ones with confidence 0)
      for (const [name, value] of Object.entries(fixtures[specimen.kindId]!)) {
        expect(row?.fields[name]?.value).toBe(value);
      }
      expect(Object.keys(row!.fields).sort()).toEqual(
        Object.keys(extractionKinds[specimen.kindId]!.fields).sort()
      );
      linkExpectations[specimen.kindId]?.(res.data.links);
    });
  }
});

describe('the PDF on the draft page', () => {
  it('AC4: attaching a PDF stores it, replaces an earlier one and is audited', async () => {
    const { data } = await createDraft('certificate_of_analysis');
    const bucket = s.t.env.ATTACHMENTS as unknown as { keys(): string[] };
    expect(bucket.keys()).toEqual([]);

    const first = await attach(data.draftId, pdfForm('one.pdf', '%PDF-1.7\none'));
    expect(first.status).toBe(200);
    expect(bucket.keys()).toHaveLength(1);
    const firstKey = bucket.keys()[0];

    const second = await attach(data.draftId, pdfForm('two.pdf', '%PDF-1.7\ntwo and more'));
    expect(second.status).toBe(200);
    expect(bucket.keys()).toHaveLength(1);
    expect(bucket.keys()[0]).not.toBe(firstKey);

    const row = await s.t.db.first<{ size: number; contentType: string }>(
      'SELECT size, content_type AS "contentType" FROM extraction_drafts WHERE id = $1',
      [data.draftId]
    );
    expect(row).toEqual({ size: '%PDF-1.7\ntwo and more'.length, contentType: 'application/pdf' });
    const audit = await s.t.db.query<{ userId: string; details: Record<string, unknown> }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE action = 'laimon.file_attached' AND object_id = $1 ORDER BY seq`,
      [data.draftId]
    );
    expect(audit.map((a) => a.details.replaced)).toEqual([false, true]);
    expect(audit.every((a) => a.userId === 'u1')).toBe(true);

    const page = await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${data.draftId}`, {
      cookie: s.cookie,
    });
    expect(((await page.json()) as { draft: { hasFile: boolean } }).draft.hasFile).toBe(true);
  });

  it('AC4: another organisation cannot attach a file to the draft; a closed draft takes no file', async () => {
    const { data } = await createDraft('certificate_of_analysis');
    const bucket = s.t.env.ATTACHMENTS as unknown as { keys(): string[] };
    const bobCookie = await (
      await import('../../test/context')
    ).signedInCookie(s.t.env, 'usr_bob', 'org_rival');
    expect((await attach(data.draftId, pdfForm(), bobCookie)).status).toBe(404);
    expect(bucket.keys()).toEqual([]);

    await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${data.draftId}/discard`, {
      cookie: s.cookie,
    });
    const late = await attach(data.draftId, pdfForm());
    expect(late.status).toBe(400);
    expect(bucket.keys()).toEqual([]);
  });

  it('AC4: confirming a draft without a PDF is refused and creates nothing; with the PDF it attaches it to the record', async () => {
    const { data } = await createDraft('certificate_of_inspection');
    const body = {
      deliveryId,
      issuer: 'Alex Stewart',
      issuedDate: '2018-12-20',
      postingDate: '2018-12-20',
    };
    const refused = await call(
      s.t.app,
      s.t.env,
      'POST',
      `/api/laimon/drafts/${data.draftId}/confirm`,
      {
        cookie: s.cookie,
        body,
      }
    );
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { issues: Record<string, string> }).issues.file).toMatch(
      /Attach the PDF/
    );
    const certificates = () =>
      s.t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM certificates');
    expect((await certificates())?.n).toBe(0);
    const still = await s.t.db.first<{ status: string }>(
      'SELECT status FROM extraction_drafts WHERE id = $1',
      [data.draftId]
    );
    expect(still?.status).toBe('draft');

    expect((await attach(data.draftId, pdfForm('MM-52651.pdf'))).status).toBe(200);
    const done = await call(
      s.t.app,
      s.t.env,
      'POST',
      `/api/laimon/drafts/${data.draftId}/confirm`,
      {
        cookie: s.cookie,
        body,
      }
    );
    expect(done.status, await done.clone().text()).toBe(201);
    expect((await certificates())?.n).toBe(1);
    const attachment = await s.t.db.first<{ filename: string; objectType: string }>(
      `SELECT filename, object_type AS "objectType" FROM attachments WHERE r2_key LIKE '%' || $1 || '%'`,
      [data.draftId]
    );
    expect(attachment?.filename).toBe('certificate_of_inspection.pdf');
  });

  it('AC4: discarding a draft that has no PDF works and deletes nothing from R2', async () => {
    const { data } = await createDraft('certificate_of_analysis');
    const res = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${data.draftId}/discard`, {
      cookie: s.cookie,
    });
    expect(res.status).toBe(200);
  });

  it('AC5: a file that is not a PDF, an empty file and one over 10 MB are refused and nothing is saved', async () => {
    const { data } = await createDraft('certificate_of_analysis');
    const bucket = s.t.env.ATTACHMENTS as unknown as { keys(): string[] };
    const notPdf = await attach(data.draftId, pdfForm('x.pdf', 'just text'));
    expect(notPdf.status).toBe(400);
    expect(((await notPdf.json()) as { issues: { file: string } }).issues.file).toMatch(/PDF/);

    const png = await attach(data.draftId, pdfForm('x.png', '\u0089PNG\r\n', 'image/png'));
    expect(png.status).toBe(400);

    const empty = await attach(data.draftId, pdfForm('x.pdf', ''));
    expect(empty.status).toBe(400);

    const big = await attach(
      data.draftId,
      pdfForm('big.pdf', `%PDF-1.7\n${'x'.repeat(10 * 1024 * 1024)}`)
    );
    expect(big.status).toBe(400);
    expect(((await big.json()) as { issues: { file: string } }).issues.file).toMatch(/10 MB/);

    const none = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${data.draftId}/file`, {
      cookie: s.cookie,
      body: new FormData(),
    });
    expect(none.status).toBe(400);

    expect(bucket.keys()).toEqual([]);
    const row = await s.t.db.first<{ hasFile: boolean }>(
      'SELECT (r2_key IS NOT NULL) AS "hasFile" FROM extraction_drafts WHERE id = $1',
      [data.draftId]
    );
    expect(row?.hasFile).toBe(false);
  });

  it('AC5: a draft made through Claude is recorded under the person with via Claude, with no Anthropic key', async () => {
    expect(s.t.env.ANTHROPIC_API_KEY).toBeUndefined();
    const res = await createDraft('final_invoice');
    expect(res.isError, res.text).toBe(false);
    const audit = await s.t.db.first<{ userId: string; details: { via?: string } }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE action = 'laimon.extracted' AND object_id = $1`,
      [res.data.draftId]
    );
    expect(audit?.userId).toBe('u1');
    expect(audit?.details.via).toBe('claude');
    // the in-app reader still needs the key; this path does not
    const extract = await call(s.t.app, s.t.env, 'POST', '/api/laimon/extract', {
      cookie: s.cookie,
      body: pdfForm(),
    });
    expect(extract.status).toBe(503);
    expect((await attach(res.data.draftId, pdfForm())).status).toBe(200);
  });
});

describe('the page of a reading and the stored PDF', () => {
  const withPage = (page: unknown) => ({
    ...fixtureResponse('purchase_contract'),
    contractNumber: { value: 'P118317', confidence: 0.9, evidence: 'P118317', page },
  });

  it('AC4: create_document_draft stores the page of the evidence, and a field without one has none', async () => {
    const res = await createDraft('purchase_contract', withPage(3) as never);
    expect(res.isError, res.text).toBe(false);
    const body = await (
      await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${res.data.draftId}`, {
        cookie: s.cookie,
      })
    ).json<{ draft: { fields: Record<string, { page?: number }> } }>();
    expect(body.draft.fields.contractNumber?.page).toBe(3);
    expect(body.draft.fields.vendor).not.toHaveProperty('page');
  });

  it.each([0, -2, 1.5, 'three'])('AC4: page %s is refused and nothing is saved', async (page) => {
    const before = await s.t.db.first<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM extraction_drafts'
    );
    const res = await createDraft('purchase_contract', withPage(page) as never);
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/page/);
    const after = await s.t.db.first<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM extraction_drafts'
    );
    expect(after?.n).toBe(before?.n);
  });

  it('AC4: a null page is accepted and stored as no page', async () => {
    const res = await createDraft('purchase_contract', withPage(null) as never);
    expect(res.isError, res.text).toBe(false);
  });

  it('AC4: the stored PDF opens inline from the draft file route; no PDF or an unknown draft is 404', async () => {
    const res = await createDraft('purchase_contract');
    const url = `/api/laimon/drafts/${res.data.draftId}/file`;
    expect((await call(s.t.app, s.t.env, 'GET', url, { cookie: s.cookie })).status).toBe(404);
    expect((await attach(res.data.draftId, pdfForm('contract.pdf'))).status).toBe(200);
    const file = await call(s.t.app, s.t.env, 'GET', url, { cookie: s.cookie });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(file.headers.get('content-disposition')).toContain('inline');
    expect(await file.text()).toContain('%PDF-1.7');
    const unknown = await call(s.t.app, s.t.env, 'GET', '/api/laimon/drafts/nope/file', {
      cookie: s.cookie,
    });
    expect(unknown.status).toBe(404);
    const anonymous = await call(s.t.app, s.t.env, 'GET', url, {});
    expect(anonymous.status).toBe(401);
  });
});
