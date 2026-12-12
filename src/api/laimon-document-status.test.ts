/**
 * GET /api/laimon/documents/:id: where an uploaded document stands, which the New document page polls so
 * its button follows the draft (Copy instruction -> Review -> Review changes -> Open). Claude's reading goes
 * through the real connector tool (create_document_draft). No Anthropic key is set.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith, type Setup } from '../checks/test-support';
import { documentAction, type DocumentStatus } from '../laimon/document-state';
import { fixtureResponse } from '../laimon/specimens';
import { call, signedInCookie } from '../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import { harnessOn, type McpHarness } from '../mcp/test-support';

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
});

async function upload(): Promise<string> {
  const form = new FormData();
  form.set('file', new File(['%PDF-1.7\nx'], 'P118317.pdf', { type: 'application/pdf' }));
  const res = await call(s.t.app, s.t.env, 'POST', '/api/laimon/documents', {
    cookie: s.cookie,
    body: form,
  });
  return ((await res.json()) as { id: string }).id;
}

const KIND = 'purchase_contract';

function reading(changes: Record<string, string> = {}) {
  const fields = fixtureResponse(KIND);
  for (const [name, value] of Object.entries(changes)) {
    fields[name] = { value, confidence: 0.9, evidence: value };
  }
  return fields;
}

async function claudeReads(documentId: string, changes: Record<string, string> = {}) {
  const done = await h.callTool(ann, 'create_document_draft', {
    kind: KIND,
    documentId,
    fields: reading(changes),
  });
  expect(done.isError, done.text).toBe(false);
}

async function status(id: string, cookie = s.cookie) {
  return call(s.t.app, s.t.env, 'GET', `/api/laimon/documents/${id}`, { cookie });
}

async function statusOf(id: string): Promise<DocumentStatus> {
  const res = await status(id);
  expect(res.status).toBe(200);
  return (await res.json()) as DocumentStatus;
}

describe('GET /api/laimon/documents/:id', () => {
  it('AC1: an unread document is unread and its action is "Copy instruction for Claude"', async () => {
    const id = await upload();
    const st = await statusOf(id);
    expect(st).toMatchObject({
      id,
      kind: 'document',
      state: 'unread',
      readingVersion: null,
      readAt: null,
      readSource: null,
      objectId: null,
    });
    expect(documentAction(st)).toEqual({ type: 'copy', label: 'Copy instruction for Claude' });
  });

  it('AC2: as soon as Claude saved the draft, the status says read (version 1, by Claude) and offers "Review contract"', async () => {
    const id = await upload();
    await claudeReads(id);
    const st = await statusOf(id);
    expect(st).toMatchObject({
      kind: KIND,
      state: 'read',
      readingVersion: 1,
      readSource: 'claude',
    });
    expect(st.readAt).toBeTruthy();
    // AC3: the button opens the review of that document's draft
    expect(documentAction(st)).toEqual({
      type: 'link',
      label: 'Review contract',
      href: `/laimon/drafts/${id}`,
    });
  });

  it('AC5: a draft read again into a new version with changed values offers "Review changes" on the compare', async () => {
    const id = await upload();
    await claudeReads(id);
    await claudeReads(id, { currency: 'EUR' });
    const st = await statusOf(id);
    expect(st).toMatchObject({ state: 'changed', readingVersion: 2 });
    expect(documentAction(st)).toEqual({
      type: 'link',
      label: 'Review changes',
      href: `/laimon/drafts/${id}#reading-compare`,
    });
  });

  it('AC5: a second reading that changed nothing stays "Review contract"', async () => {
    const id = await upload();
    await claudeReads(id);
    await claudeReads(id);
    expect((await statusOf(id)).state).toBe('read');
  });

  it('AC4: a confirmed draft offers "Open contract", linked to the created contract', async () => {
    const id = await upload();
    await claudeReads(id);
    // The confirm flow itself is covered by laimon-confirm.test.ts; here the draft is stored as it leaves it.
    await s.t.db.execute(
      `UPDATE extraction_drafts SET status = 'confirmed', object_id = 'con_9' WHERE id = $1`,
      [id]
    );
    const st = await statusOf(id);
    expect(st).toMatchObject({ state: 'confirmed', objectId: 'con_9' });
    expect(documentAction(st)).toEqual({
      type: 'link',
      label: 'Open contract',
      href: '/process/purchasing/contracts/con_9',
    });
  });

  it('AC6: a discarded draft is a label with no action', async () => {
    const id = await upload();
    await claudeReads(id);
    const res = await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${id}/discard`, {
      cookie: s.cookie,
    });
    expect(res.status).toBeLessThan(300);
    const st = await statusOf(id);
    expect(st.state).toBe('discarded');
    expect(documentAction(st)).toEqual({ type: 'label', label: 'Draft discarded' });
  });

  it('another organisation, a signed-out visitor and an unknown id get nothing', async () => {
    const id = await upload();
    await h.addUser({ orgId: 'org_rival', orgName: 'Rival', sub: 'bob', email: 'b@r.test' });
    const rival = await s.t.db.first<{ id: string }>(
      "SELECT user_id AS id FROM memberships WHERE organisation_id = 'org_rival'"
    );
    const cookieB = await signedInCookie(s.t.env, rival!.id, 'org_rival');
    expect((await status(id, cookieB)).status).toBe(404);
    expect((await call(s.t.app, s.t.env, 'GET', `/api/laimon/documents/${id}`)).status).toBe(401);
    expect((await status('drf_nope')).status).toBe(404);
  });
});

interface ListAnswer {
  documents: { id: string }[];
  drafted: {
    id: string;
    kind: string;
    kindLabel: string;
    hasFile: boolean;
    uploadedByYou: boolean;
  }[];
}

async function lists(cookie = s.cookie): Promise<ListAnswer> {
  const res = await call(s.t.app, s.t.env, 'GET', '/api/laimon/documents', { cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as ListAnswer;
}

describe('GET /api/laimon/documents: drafted, ready to check', () => {
  it('a document Claude read moves from waiting to drafted, with its kind, and leaves once confirmed or discarded', async () => {
    const first = await upload();
    const second = await upload();
    expect((await lists()).documents.map((d) => d.id).sort()).toEqual([first, second].sort());
    expect((await lists()).drafted).toEqual([]);

    await claudeReads(first);
    const after = await lists();
    expect(after.documents.map((d) => d.id)).toEqual([second]);
    expect(after.drafted).toHaveLength(1);
    expect(after.drafted[0]).toMatchObject({
      id: first,
      kind: KIND,
      kindLabel: 'Purchase contract (from the vendor)',
      hasFile: true,
      uploadedByYou: true,
    });

    await claudeReads(second);
    await s.t.db.execute(
      `UPDATE extraction_drafts SET status = 'confirmed', object_id = 'con_9' WHERE id = $1`,
      [first]
    );
    await call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${second}/discard`, {
      cookie: s.cookie,
    });
    expect(await lists()).toEqual({ documents: [], drafted: [] });
  });

  it('a draft from a PDF pasted in the chat is listed as drafted without a file', async () => {
    const done = await h.callTool(ann, 'create_document_draft', {
      kind: KIND,
      fileName: 'chat.pdf',
      fields: reading(),
    });
    expect(done.isError, done.text).toBe(false);
    const { drafted } = await lists();
    expect(drafted).toHaveLength(1);
    expect(drafted[0]).toMatchObject({ kind: KIND, hasFile: false });
  });

  it('another organisation does not see the drafted documents', async () => {
    await claudeReads(await upload());
    await h.addUser({ orgId: 'org_rival', orgName: 'Rival', sub: 'bob', email: 'b@r.test' });
    const rival = await s.t.db.first<{ id: string }>(
      "SELECT user_id AS id FROM memberships WHERE organisation_id = 'org_rival'"
    );
    const cookieB = await signedInCookie(s.t.env, rival!.id, 'org_rival');
    expect(await lists(cookieB)).toEqual({ documents: [], drafted: [] });
  });
});
