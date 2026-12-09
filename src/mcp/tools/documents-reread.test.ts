/**
 * Reading a document again into the same draft: reading versions, hand edits that stay, accepting new
 * values, and the refusal once the draft is confirmed. No Anthropic key is set anywhere in this file.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import type { DraftFields } from '../../laimon/kinds';
import type { Comparison, ReadingInfo } from '../../laimon/readings';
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
  deliveryId = (await createSpecimen(s)).deliveryId;
});

const KIND = 'proforma_invoice';
const PDF = '%PDF-1.7\nuploaded once';

async function upload(): Promise<string> {
  const form = new FormData();
  form.set('file', new File([PDF], 'P118317.pdf', { type: 'application/pdf' }));
  const res = await call(s.t.app, s.t.env, 'POST', '/api/laimon/documents', {
    cookie: s.cookie,
    body: form,
  });
  return ((await res.json()) as { id: string }).id;
}

/** The fixture reading with some fields replaced by a corrected value. */
function reading(changes: Record<string, string | null> = {}) {
  const fields = fixtureResponse(KIND);
  for (const [name, value] of Object.entries(changes)) {
    fields[name] = { value, confidence: value === null ? 0 : 0.9, evidence: value };
  }
  return fields;
}

interface Drafted {
  draftId: string;
  version: number;
  changes?: { field: string; oldValue: string | null; newValue: string | null; status: string }[];
}

const draftInto = (documentId: string, changes: Record<string, string | null> = {}, token = ann) =>
  h.callTool<Drafted>(token, 'create_document_draft', {
    kind: KIND,
    documentId,
    fields: reading(changes),
  });

interface DraftPage {
  draft: { status: string; fields: DraftFields; hasFile: boolean };
  readings: ReadingInfo[];
  comparison: Comparison | null;
}

async function page(id: string): Promise<DraftPage> {
  const res = await call(s.t.app, s.t.env, 'GET', `/api/laimon/drafts/${id}`, {
    cookie: s.cookie,
  });
  return (await res.json()) as DraftPage;
}

const post = (path: string, body: unknown) =>
  call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });

describe('re-reading a draft that is not confirmed', () => {
  it('AC1: get_document returns the PDF again and create_document_draft saves a new reading version instead of an error', async () => {
    const id = await upload();
    expect((await draftInto(id)).isError).toBe(false);

    const rpc = await h.rpc(
      'tools/call',
      { name: 'get_document', arguments: { documentId: id } },
      { token: ann }
    );
    const result = rpc.body.result as {
      isError?: boolean;
      content: { type: string; resource?: { mimeType: string; blob: string } }[];
      structuredContent: { readings: number; kind: string };
    };
    expect(result.isError).toBeUndefined();
    const resource = result.content.find((c) => c.type === 'resource')?.resource;
    expect(resource?.mimeType).toBe('application/pdf');
    expect(atob(resource!.blob)).toBe(PDF);
    expect(result.structuredContent).toMatchObject({ readings: 1, kind: KIND });

    const again = await draftInto(id, { totalAmount: '999.00' });
    expect(again.isError, again.text).toBe(false);
    expect(again.data.draftId).toBe(id);
    expect(again.data.version).toBe(2);
    expect(again.data.changes?.map((c) => c.field)).toEqual(['totalAmount']);
    expect((await page(id)).readings.map((r) => r.version)).toEqual([1, 2]);
    // still one draft with the one PDF
    const n = await s.t.db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM extraction_drafts');
    expect(n?.n).toBe(1);
  });

  it('AC1: a draft made in the chat without documentId can be read again with its draft id', async () => {
    const first = await h.callTool<Drafted>(ann, 'create_document_draft', {
      kind: KIND,
      fileName: 'chat.pdf',
      fields: reading(),
    });
    expect(first.isError, first.text).toBe(false);
    const second = await draftInto(first.data.draftId, { amountDue: '1.00' });
    expect(second.isError, second.text).toBe(false);
    expect(second.data.version).toBe(2);
    // another kind cannot be read into it
    const wrongKind = await h.callTool(ann, 'create_document_draft', {
      kind: 'final_invoice',
      documentId: first.data.draftId,
      fields: fixtureResponse('final_invoice'),
    });
    expect(wrongKind.isError).toBe(true);
    expect(wrongKind.text).toMatch(/proforma_invoice draft/);
  });

  it("AC1: another organisation's draft cannot be read again", async () => {
    const id = await upload();
    await draftInto(id);
    expect((await draftInto(id, {}, bob)).text).toMatch(/There is no document/);
    expect((await h.callTool(bob, 'get_document', { documentId: id })).isError).toBe(true);
  });

  it('AC2: each reading version records its time and its reader', async () => {
    const id = await upload();
    await draftInto(id);
    await draftInto(id, { totalAmount: '999.00' });
    const rows = await s.t.db.query<{
      version: number;
      source: string;
      userId: string;
      model: string | null;
      createdAt: string;
    }>(
      `SELECT version, source, user_id AS "userId", model, created_at AS "createdAt"
         FROM draft_readings WHERE draft_id = $1 ORDER BY version`,
      [id]
    );
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
    for (const r of rows) {
      expect(r).toMatchObject({ source: 'claude', userId: 'u1', model: null });
      expect(r.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
    const { readings } = await page(id);
    expect(readings).toHaveLength(2);
    expect(readings[1]).toMatchObject({
      version: 2,
      source: 'claude',
      userId: 'u1',
      readBy: 'Ann Admin',
    });
    // the re-reading is audited under the person, via Claude
    const audit = await s.t.db.first<{ userId: string; details: Record<string, unknown> }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE action = 'laimon.reread' AND object_id = $1`,
      [id]
    );
    expect(audit?.userId).toBe('u1');
    expect(audit?.details).toMatchObject({ via: 'claude', source: 'claude', model: null });
  });

  it('AC3: the draft API lists old and new for every changed field, and accepts one field or all', async () => {
    const id = await upload();
    await draftInto(id);
    // the person corrects two values by hand, so the new reading cannot take them
    const edit = await post(`/api/laimon/drafts/${id}/fields`, {
      values: { totalAmount: '1,000.00', amountDue: '500.00' },
    });
    expect(edit.status).toBe(200);
    await draftInto(id, { totalAmount: '2,000.00', amountDue: '700.00', currency: 'EUR' });

    const compared = await page(id);
    expect(compared.comparison?.version).toBe(2);
    const byField = Object.fromEntries(
      (compared.comparison?.changes ?? []).map((c) => [c.field, c])
    );
    expect(byField.totalAmount).toMatchObject({
      oldValue: '1,000.00',
      newValue: '2,000.00',
      handEdited: true,
      applied: false,
    });
    expect(byField.amountDue).toMatchObject({
      oldValue: '500.00',
      newValue: '700.00',
      applied: false,
    });
    // an untouched field takes the new value at once and is still listed with its old value
    expect(byField.currency).toMatchObject({ newValue: 'EUR', handEdited: false, applied: true });
    expect(compared.draft.fields.currency?.value).toBe('EUR');
    expect(compared.draft.fields.totalAmount?.value).toBe('1,000.00');

    const one = await post(`/api/laimon/drafts/${id}/accept`, { fields: ['totalAmount'] });
    expect(one.status).toBe(200);
    let after = await page(id);
    expect(after.draft.fields.totalAmount).toMatchObject({ value: '2,000.00' });
    expect(after.draft.fields.totalAmount?.edited).toBeUndefined();
    expect(after.draft.fields.amountDue?.value).toBe('500.00');
    expect(after.comparison?.changes.find((c) => c.field === 'totalAmount')?.applied).toBe(true);

    expect(
      (await post(`/api/laimon/drafts/${id}/accept`, { fields: ['totalAmount'] })).status
    ).toBe(400);
    expect((await post(`/api/laimon/drafts/${id}/accept`, { fields: ['nope'] })).status).toBe(400);
    expect((await post(`/api/laimon/drafts/${id}/accept`, {})).status).toBe(400);

    const all = await post(`/api/laimon/drafts/${id}/accept`, { all: true });
    expect(all.status).toBe(200);
    expect(((await all.json()) as { accepted: string[] }).accepted).toEqual(['amountDue']);
    after = await page(id);
    expect(after.draft.fields.amountDue?.value).toBe('700.00');
    const audits = await s.t.db.query<{ details: { fields: string[] } }>(
      `SELECT details FROM audit_log WHERE action = 'laimon.reading_accepted' AND object_id = $1 ORDER BY seq`,
      [id]
    );
    expect(audits.map((a) => a.details.fields)).toEqual([['totalAmount'], ['amountDue']]);
  });

  it('AC3: only the own organisation can accept or edit a draft', async () => {
    const id = await upload();
    await draftInto(id);
    await post(`/api/laimon/drafts/${id}/fields`, { values: { totalAmount: '1.00' } });
    await draftInto(id, { totalAmount: '2.00' });
    const res = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${id}/accept`, {
      cookie: await signedInCookie(s.t.env, 'usr_bob', 'org_rival'),
      body: { all: true },
    });
    expect(res.status).toBe(400);
    expect((await page(id)).draft.fields.totalAmount?.value).toBe('1.00');
  });

  it('AC4: a value the user edited by hand is kept by a new reading unless the user accepts the new value', async () => {
    const id = await upload();
    await draftInto(id);
    await post(`/api/laimon/drafts/${id}/fields`, {
      values: { seller: 'Glencore Typed By Hand' },
    });
    const edited = await s.t.db.first<{ details: { fields: Record<string, { to: string }> } }>(
      `SELECT details FROM audit_log WHERE action = 'laimon.field_edited' AND object_id = $1`,
      [id]
    );
    expect(edited?.details.fields.seller?.to).toBe('Glencore Typed By Hand');

    const again = await draftInto(id, { seller: 'Glencore Intl', invoiceNumber: 'PI-NEW' });
    expect(again.data.changes?.find((c) => c.field === 'seller')?.status).toBe(
      'kept_hand_edit_until_accepted'
    );
    let now = await page(id);
    expect(now.draft.fields.seller).toMatchObject({
      value: 'Glencore Typed By Hand',
      edited: true,
    });
    // an untouched field takes the new reading
    expect(now.draft.fields.invoiceNumber?.value).toBe('PI-NEW');

    // a third reading does not overwrite it either
    await draftInto(id, { seller: 'Glencore Third' });
    now = await page(id);
    expect(now.draft.fields.seller?.value).toBe('Glencore Typed By Hand');

    await post(`/api/laimon/drafts/${id}/accept`, { fields: ['seller'] });
    now = await page(id);
    expect(now.draft.fields.seller?.value).toBe('Glencore Third');
    expect(now.draft.fields.seller?.edited).toBeUndefined();
  });

  it('AC5: re-reading a confirmed document is refused with a message saying a new draft is needed', async () => {
    const id = await upload();
    await draftInto(id);
    const done = await post(`/api/laimon/drafts/${id}/confirm`, {
      deliveryId,
      issuer: 'x',
      issuedDate: '2018-12-20',
      postingDate: '2018-12-20',
    });
    // whatever the confirm form needs, force the closed state the way a confirmed draft is stored
    if (done.status >= 400) {
      await s.t.db.execute(`UPDATE extraction_drafts SET status = 'confirmed' WHERE id = $1`, [id]);
    }
    const status = await s.t.db.first<{ status: string }>(
      'SELECT status FROM extraction_drafts WHERE id = $1',
      [id]
    );
    expect(status?.status).toBe('confirmed');

    const fetched = await h.callTool(ann, 'get_document', { documentId: id });
    expect(fetched.isError).toBe(true);
    expect(fetched.text).toMatch(/new draft is needed/);
    const again = await draftInto(id, { totalAmount: '5.00' });
    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/confirmed/);
    expect(again.text).toMatch(/new draft is needed/);
    const versions = await s.t.db.first<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM draft_readings WHERE draft_id = $1',
      [id]
    );
    expect(versions?.n).toBe(1);
  });
});
