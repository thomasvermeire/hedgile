import { describe, expect, it } from 'vitest';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';

const FIELDS = {
  name: { value: 'Rival Metals GmbH', confidence: 0.95, evidence: 'Rival Metals GmbH' },
  country: { value: 'DE', confidence: 0.7, evidence: 'Hamburg, Germany' },
  vatNumber: { value: null, confidence: 0, evidence: null },
  address: { value: 'Hafenstr. 1, Hamburg', confidence: 0.9, evidence: 'Hafenstr. 1' },
};

/** A fake Claude API: answers every message request with the given text. */
function fakeClaude(text: string, requests: string[] = []): typeof fetch {
  return async (input, init) => {
    requests.push(String(input instanceof Request ? input.url : input));
    void init;
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
}

async function setup(opts: { fetch?: typeof fetch; key?: string | null } = {}) {
  const ctx = await testApp({
    fetch: opts.fetch,
    env: opts.key === null ? { ANTHROPIC_API_KEY: undefined } : { ANTHROPIC_API_KEY: 'sk-test' },
  });
  await seedOrgWithUser(ctx.db, {
    orgId: 'org_a',
    orgName: 'A',
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  const cookie = await signedInCookie(ctx.env, 'u1', 'org_a');
  return { ...ctx, cookie };
}

function pdfForm(body = 'hello', name = 'letter.pdf'): FormData {
  const form = new FormData();
  form.set('file', new File([`%PDF-1.7\n${body}`], name, { type: 'application/pdf' }));
  form.set('kind', 'company');
  return form;
}

describe('/api/laimon', () => {
  it('requires a session', async () => {
    const { app, env } = await setup();
    expect((await call(app, env, 'POST', '/api/laimon/chat', { body: {} })).status).toBe(401);
  });

  it('AC2: with the key configured, the chat API answers a question through the (fake) Claude', async () => {
    const urls: string[] = [];
    const { app, env, cookie } = await setup({ fetch: fakeClaude('Hello from Laimon', urls) });
    const res = await call(app, env, 'POST', '/api/laimon/chat', {
      cookie,
      body: { page: '/', messages: [{ role: 'user', content: 'Hi' }] },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: 'Hello from Laimon' });
    expect(urls[0]).toContain('api.anthropic.com');
  });

  it('chat refuses a bad body with 400', async () => {
    const { app, env, cookie } = await setup({ fetch: fakeClaude('x') });
    const res = await call(app, env, 'POST', '/api/laimon/chat', {
      cookie,
      body: { messages: [] },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid');
  });

  it('AC3: is 503 with a user-facing message when Laimon is off', async () => {
    const { app, env, cookie } = await setup({ key: null });
    const chat = await call(app, env, 'POST', '/api/laimon/chat', {
      cookie,
      body: { messages: [{ role: 'user', content: 'Hi' }] },
    });
    expect(chat.status).toBe(503);
    const { error } = (await chat.clone().json()) as { error: string };
    expect(error).toBe(
      "Laimon isn't available yet. You can use Hedgile from Claude instead: see the Claude page."
    );
    expect(error).not.toContain('ANTHROPIC_API_KEY');
    const extract = await call(app, env, 'POST', '/api/laimon/extract', {
      cookie,
      body: pdfForm(),
    });
    expect(extract.status).toBe(503);
  });

  it('extract makes a draft; confirm creates the company; a second confirm is refused', async () => {
    const { app, env, cookie, db } = await setup({ fetch: fakeClaude(JSON.stringify(FIELDS)) });
    const res = await call(app, env, 'POST', '/api/laimon/extract', { cookie, body: pdfForm() });
    expect(res.status).toBe(201);
    const { draftId, draftUrl } = (await res.json()) as { draftId: string; draftUrl: string };
    expect(draftUrl).toBe(`/laimon/drafts/${draftId}`);

    const got = await call(app, env, 'GET', `/api/laimon/drafts/${draftId}`, { cookie });
    expect(got.status).toBe(200);
    const page = (await got.json()) as {
      draft: { status: string; fields: typeof FIELDS };
      kindLabel: string;
    };
    expect(page.draft.status).toBe('draft');
    expect(page.draft.fields.name.value).toBe('Rival Metals GmbH');

    const confirm = () =>
      call(app, env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
        cookie,
        body: { name: 'Rival Metals GmbH', country: 'DE', vatNumber: 'DE123456789' },
      });
    const done = await confirm();
    expect(done.status).toBe(201);
    const { id } = (await done.json()) as { id: string };
    const company = await db.first<{ vat_number: string }>(
      'SELECT vat_number FROM companies WHERE id = $1',
      [id]
    );
    expect(company?.vat_number).toBe('DE123456789');
    const attachments = await db.query('SELECT id FROM attachments WHERE object_id = $1', [id]);
    expect(attachments).toHaveLength(1);

    const again = await confirm();
    expect(again.status).toBe(400);
    expect(((await again.json()) as { issues: Record<string, string> }).issues.form).toBeTruthy();
  });

  it('extract refuses a file that is not a PDF', async () => {
    const { app, env, cookie } = await setup({ fetch: fakeClaude(JSON.stringify(FIELDS)) });
    const form = new FormData();
    form.set('file', new File(['<html>'], 'x.pdf', { type: 'application/pdf' }));
    const res = await call(app, env, 'POST', '/api/laimon/extract', { cookie, body: form });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid');
  });

  it('discard closes the draft; another organisation cannot see it', async () => {
    const { app, env, cookie, db } = await setup({ fetch: fakeClaude(JSON.stringify(FIELDS)) });
    const res = await call(app, env, 'POST', '/api/laimon/extract', { cookie, body: pdfForm() });
    const { draftId } = (await res.json()) as { draftId: string };

    await seedOrgWithUser(db, { orgId: 'org_b', orgName: 'B', userId: 'u2', email: 'b@x.test' });
    const other = await signedInCookie(env, 'u2', 'org_b');
    expect(
      (await call(app, env, 'GET', `/api/laimon/drafts/${draftId}`, { cookie: other })).status
    ).toBe(404);
    expect(
      (await call(app, env, 'POST', `/api/laimon/drafts/${draftId}/discard`, { cookie: other }))
        .status
    ).toBe(404);

    const discarded = await call(app, env, 'POST', `/api/laimon/drafts/${draftId}/discard`, {
      cookie,
    });
    expect(discarded.status).toBe(200);
    const row = await db.first<{ status: string }>(
      'SELECT status FROM extraction_drafts WHERE id = $1',
      [draftId]
    );
    expect(row?.status).toBe('discarded');
  });
  it('AC3 partner-match proposes an unknown partner without creating it; confirm creates it', async () => {
    const { app, env, cookie } = await setup({ fetch: fakeClaude('x') });
    const match = await call(app, env, 'POST', '/api/laimon/partner-match', {
      cookie,
      body: { role: 'vendor', name: 'Rival Metals GmbH', address: 'Hafenstr. 1, Hamburg' },
    });
    expect(match.status).toBe(200);
    const body = (await match.json()) as { status: string; proposal: { name: string } };
    expect(body).toMatchObject({ status: 'proposed', proposal: { name: 'Rival Metals GmbH' } });
    const list = async () =>
      (
        (await (await call(app, env, 'GET', '/api/partners', { cookie })).json()) as {
          partners: unknown[];
        }
      ).partners;
    expect(await list()).toHaveLength(0);

    const created = await call(app, env, 'POST', '/api/laimon/partner-proposals/confirm', {
      cookie,
      body: { role: 'vendor', ...body.proposal },
    });
    expect(created.status).toBe(201);
    expect(await list()).toHaveLength(1);
  });

  it('partner-match refuses a bad body and needs a session', async () => {
    const { app, env, cookie } = await setup({ fetch: fakeClaude('x') });
    expect(
      (await call(app, env, 'POST', '/api/laimon/partner-match', { cookie, body: { role: 'x' } }))
        .status
    ).toBe(400);
    expect(
      (
        await call(app, env, 'POST', '/api/laimon/partner-match', {
          body: { role: 'vendor', name: 'A' },
        })
      ).status
    ).toBe(401);
  });
});
