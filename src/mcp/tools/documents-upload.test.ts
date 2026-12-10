/**
 * Upload once, Claude fetches it: the New document endpoint, list_documents, get_document and
 * create_document_draft with documentId. No Anthropic key is set anywhere in this file.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { fixtureResponse } from '../../laimon/specimens';
import { call, signedInCookie } from '../../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;
let bob: string;
let deliveryId: string;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  await h.addUser({ orgId: 'org_rival', orgName: 'Rival', sub: 'bob', email: 'b@r.test' });
  bob = await h.token('bob');
  const specimen = await createSpecimen(s);
  deliveryId = specimen.deliveryId;
});

const pdfForm = (
  name = 'P118317.pdf',
  content = '%PDF-1.7\nuploaded once',
  type = 'application/pdf'
) => {
  const form = new FormData();
  form.set('file', new File([content], name, { type }));
  return form;
};

const upload = (cookie = s.cookie, form = pdfForm()) =>
  call(s.t.app, s.t.env, 'POST', '/api/laimon/documents', { cookie, body: form });

const bucket = () => s.t.env.ATTACHMENTS as unknown as { keys(): string[] };

describe('upload once, Claude fetches it', () => {
  it('AC4: a document uploaded once is fetched by Claude, drafted and attached on confirm without a second upload', async () => {
    const res = await upload();
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(bucket().keys()).toHaveLength(1);
    const uploadAudit = await s.t.db.first<{ userId: string }>(
      `SELECT user_id AS "userId" FROM audit_log WHERE action = 'laimon.document_uploaded' AND object_id = $1`,
      [id]
    );
    expect(uploadAudit?.userId).toBe('u1');

    const listed = await h.callTool<{
      items: { id: string; filename: string; uploadedBy: string; url: string }[];
    }>(ann, 'list_documents');
    expect(listed.data.items).toHaveLength(1);
    expect(listed.data.items[0]).toMatchObject({
      id,
      filename: 'P118317.pdf',
      uploadedBy: 'Ann Admin',
    });
    expect(listed.data.items[0]?.url).toMatch(new RegExp(`/laimon/drafts/${id}$`));

    // get_document returns the PDF as an embedded resource; structuredContent stays small
    const rpc = await h.rpc(
      'tools/call',
      { name: 'get_document', arguments: { documentId: id } },
      { token: ann }
    );
    const result = rpc.body.result as {
      isError?: boolean;
      content: {
        type: string;
        text?: string;
        resource?: { uri: string; mimeType: string; blob: string };
      }[];
      structuredContent: Record<string, unknown>;
    };
    expect(result.isError).toBeUndefined();
    const resource = result.content.find((c) => c.type === 'resource')?.resource;
    expect(resource?.mimeType).toBe('application/pdf');
    expect(resource?.uri).toBe(`hedgile://documents/${id}`);
    expect(atob(resource!.blob)).toBe('%PDF-1.7\nuploaded once');
    expect(result.content.find((c) => c.type === 'text')?.text).toMatch(
      /P118317\.pdf.*create_document_draft/s
    );
    expect(JSON.stringify(result.structuredContent)).not.toContain(resource!.blob);
    expect(result.structuredContent).toMatchObject({ id, filename: 'P118317.pdf' });

    // AC2: create_document_draft fills that document, no second file
    const draft = await h.callTool<{ draftId: string; pdfAttached: boolean }>(
      ann,
      'create_document_draft',
      {
        kind: 'certificate_of_inspection',
        documentId: id,
        fields: fixtureResponse('certificate_of_inspection'),
      }
    );
    expect(draft.isError, draft.text).toBe(false);
    expect(draft.data.draftId).toBe(id);
    expect(draft.data.pdfAttached).toBe(true);
    expect(bucket().keys()).toHaveLength(1);
    const page = await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${id}`, {
      cookie: s.cookie,
    });
    expect(
      ((await page.json()) as { draft: { hasFile: boolean; kind: string } }).draft
    ).toMatchObject({ hasFile: true, kind: 'certificate_of_inspection' });
    const audit = await s.t.db.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM audit_log WHERE action = 'laimon.extracted' AND object_id = $1`,
      [id]
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.details).toMatchObject({ via: 'claude', source: 'claude', model: null });

    // no longer waiting
    expect((await h.callTool<{ items: unknown[] }>(ann, 'list_documents')).data.items).toEqual([]);

    // confirm works without attaching again, and the PDF goes with the record
    const done = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${id}/confirm`, {
      cookie: s.cookie,
      body: {
        deliveryId,
        issuer: 'Alex Stewart',
        issuedDate: '2018-12-20',
        postingDate: '2018-12-20',
      },
    });
    expect(done.status, await done.clone().text()).toBe(201);
    const att = await s.t.db.first<{ filename: string }>(
      `SELECT filename FROM attachments WHERE r2_key LIKE '%' || $1 || '%'`,
      [id]
    );
    expect(att?.filename).toBe('P118317.pdf');
  });

  it("AC2: create_document_draft refuses another organisation's document and an unknown one, and reads a drafted one again", async () => {
    const { id } = (await (await upload()).json()) as { id: string };
    const fill = (token: string, documentId: string) =>
      h.callTool(token, 'create_document_draft', {
        kind: 'proforma_invoice',
        documentId,
        fields: fixtureResponse('proforma_invoice'),
      });
    expect((await fill(ann, id)).isError).toBe(false);
    // a document already read into an open draft is read again: a new version of the same draft
    const again = await fill(ann, id);
    expect(again.isError, again.text).toBe(false);
    expect(again.text).toMatch(/"version":\s*2/);
    const foreign = await fill(bob, id);
    expect(foreign.isError).toBe(true);
    expect(foreign.text).toMatch(/There is no document/);
    expect((await fill(ann, 'drf_nope')).isError).toBe(true);
    expect((await h.callTool(ann, 'get_document', { documentId: id })).isError).toBe(false);
    expect((await h.callTool(bob, 'get_document', { documentId: id })).isError).toBe(true);
    expect((await h.callTool<{ items: unknown[] }>(bob, 'list_documents')).data.items).toEqual([]);
  });

  it('AC2: a discarded document cannot be fetched', async () => {
    const { id } = (await (await upload()).json()) as { id: string };
    await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${id}/discard`, { cookie: s.cookie });
    const fetched = await h.callTool(ann, 'get_document', { documentId: id });
    expect(fetched.isError).toBe(true);
    expect(fetched.text).toMatch(/discarded/);
  });

  it('AC5: the upload endpoint refuses non-PDF, empty and over-10-MB files and saves nothing', async () => {
    const bad = [
      pdfForm('a.txt', 'hello', 'text/plain'),
      pdfForm('a.pdf', ''),
      pdfForm('big.pdf', `%PDF-1.7\n${'x'.repeat(10 * 1024 * 1024)}`),
      new FormData(),
    ];
    for (const form of bad) expect((await upload(s.cookie, form)).status).toBe(400);
    expect(bucket().keys()).toEqual([]);
    const n = await s.t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM extraction_drafts');
    expect(n?.n).toBe(0);
  });

  it('AC5: any member can upload, the waiting list shows only the own organisation, and no Anthropic key is needed', async () => {
    expect(s.t.env.ANTHROPIC_API_KEY).toBeUndefined();
    const bobCookie = await signedInCookie(s.t.env, 'usr_bob', 'org_rival');
    expect((await upload(bobCookie)).status).toBe(201);
    expect((await upload()).status).toBe(201);
    const mine = await call(s.t.app, s.t.env, 'GET', '/api/laimon/documents', { cookie: s.cookie });
    const list = (
      (await mine.json()) as { documents: { uploadedByYou: boolean; filename: string }[] }
    ).documents;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ uploadedByYou: true, filename: 'P118317.pdf' });
  });
});
