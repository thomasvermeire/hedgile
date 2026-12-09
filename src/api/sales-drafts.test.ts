import { describe, expect, it } from 'vitest';
import { S118360_ESSENTIALS } from '../sales-drafts/s118360.fixture';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile } from '../test/db';

/** A fake Claude API: every message request is answered with this reading (as the structured answer). */
function fakeClaude(reading: unknown): typeof fetch {
  return async () =>
    new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify(reading) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
}

const reading = {
  ...S118360_ESSENTIALS,
  customerName: 'Traxys',
};

async function setup(opts: { fetch?: typeof fetch; key?: string | null; now?: () => Date } = {}) {
  const ctx = await testApp({
    fetch: opts.fetch,
    env: opts.key === null ? { ANTHROPIC_API_KEY: undefined } : { ANTHROPIC_API_KEY: 'sk-test' },
    now: opts.now ?? (() => new Date('2026-12-08T10:00:00Z')),
  });
  await seedOrgWithUser(ctx.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    role: 'user',
  });
  await runSqlFile(ctx.db, 'db/reset-demo.sql');
  const cookie = await signedInCookie(ctx.env, 'u1', 'org_hedgile');
  return { ...ctx, cookie };
}

describe('/api/sales-drafts', () => {
  it('requires a session', async () => {
    const { app, env } = await setup();
    expect((await call(app, env, 'POST', '/api/sales-drafts', { body: {} })).status).toBe(401);
  });

  it('runs the main flow: chat, edit the wording, generate the PDF, download it', async () => {
    const { app, env, cookie } = await setup({ fetch: fakeClaude(reading) });
    const created = await call(app, env, 'POST', '/api/sales-drafts', {
      cookie,
      body: { postingDate: '2018-11-18' },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const chat = await call(app, env, 'POST', `/api/sales-drafts/${id}/messages`, {
      cookie,
      body: { content: 'Traxys buys 657,407.4074 kg of M-0001 ...' },
    });
    expect(chat.status).toBe(200);
    const chatBody = (await chat.json()) as {
      reply: string;
      draft: { customer: { number: string }; missing: string[] };
    };
    expect(chatBody.draft.customer.number).toBe('C000001');
    expect(chatBody.draft.missing).toEqual([]);

    const edit = await call(app, env, 'PUT', `/api/sales-drafts/${id}/clauses`, {
      cookie,
      body: { clauses: [{ id: 'delivery', text: 'Delivered CIF Shanghai.' }] },
    });
    expect(edit.status).toBe(200);

    const generated = await call(app, env, 'POST', `/api/sales-drafts/${id}/generate`, { cookie });
    expect(generated.status).toBe(201);
    const result = (await generated.json()) as {
      downloadUrl: string;
      contractNumber: string;
      backdated: boolean;
    };
    expect(result).toMatchObject({ contractNumber: 'S118360', backdated: true });

    const pdf = await call(app, env, 'GET', result.downloadUrl, { cookie });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const text = await pdf.text();
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('Delivered CIF Shanghai.');
  });

  it('AC3 a future posting date is refused outside test mode; today is the default', async () => {
    // The system date is stamped by the database with the real clock, so this test runs the app
    // on the real clock too: with a fixed app date, "today" stops matching the system date the
    // day after that date and the default posting date reads as backdated.
    const { app, env, cookie } = await setup({ now: () => new Date() });
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const future = await call(app, env, 'POST', '/api/sales-drafts', {
      cookie,
      body: { postingDate: tomorrow },
    });
    expect(future.status).toBe(400);
    const created = await call(app, env, 'POST', '/api/sales-drafts', { cookie, body: {} });
    const { id } = (await created.json()) as { id: string };
    const got = await call(app, env, 'GET', `/api/sales-drafts/${id}`, { cookie });
    const { draft } = (await got.json()) as { draft: { postingDate: string; backdated: boolean } };
    expect(draft).toMatchObject({ postingDate: today, backdated: false });
  });

  it('answers 503 without a Claude key, 404 for an unknown draft, 400 for an incomplete one', async () => {
    const { app, env, cookie } = await setup({ key: null });
    const created = await call(app, env, 'POST', '/api/sales-drafts', { cookie, body: {} });
    const { id } = (await created.json()) as { id: string };
    expect(
      (
        await call(app, env, 'POST', `/api/sales-drafts/${id}/messages`, {
          cookie,
          body: { content: 'hi' },
        })
      ).status
    ).toBe(503);
    expect((await call(app, env, 'GET', '/api/sales-drafts/sdr_nope', { cookie })).status).toBe(
      404
    );
    const incomplete = await call(app, env, 'POST', `/api/sales-drafts/${id}/generate`, { cookie });
    expect(incomplete.status).toBe(400);
    expect(
      ((await incomplete.json()) as { issues: Record<string, string> }).issues.contractNumber
    ).toBeTruthy();
    expect(
      (
        await call(app, env, 'POST', `/api/sales-drafts/${id}/messages`, {
          cookie,
          body: { content: '' },
        })
      ).status
    ).toBe(400);
  });
});
