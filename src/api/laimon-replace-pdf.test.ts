/**
 * Replacing the PDF of a draft that was already read: the new PDF is read again (by Laimon here, or by
 * Claude on the person's ask), its name is shown, and a first attach or an unread document is not read.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DraftFields } from '../laimon/kinds';
import type { ReadingInfo } from '../laimon/readings';
import { glencoreClaude, type FakeRequest } from '../reading-rules/test-support';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

interface Ctx {
  app: Awaited<ReturnType<typeof testApp>>['app'];
  env: Env;
  db: TestDb;
  cookie: string;
}

let x: Ctx;
let seen: FakeRequest[];

/** `failAfter`: Laimon answers that many readings, then fails (an outage while the new PDF is read). */
async function setup(key: string | null = 'sk-test', failAfter = Infinity): Promise<void> {
  seen = [];
  const claude = glencoreClaude(seen);
  let calls = 0;
  const fetch: typeof globalThis.fetch = async (input, init) =>
    ++calls > failAfter
      ? new Response(
          JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'down' } }),
          {
            status: 500,
            headers: { 'content-type': 'application/json' },
          }
        )
      : claude(input, init);
  const t = await testApp({ fetch, env: { ANTHROPIC_API_KEY: key ?? undefined } });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  await runSqlFile(t.db, 'db/reset-demo.sql');
  x = { ...t, cookie: await signedInCookie(t.env, 'u1', 'org_hedgile') };
}

beforeEach(() => setup());

const send = (method: string, path: string, body?: unknown) =>
  call(x.app, x.env, method, `/api${path}`, { cookie: x.cookie, body });
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const pdf = (text: string, name: string) => {
  const form = new FormData();
  form.set('file', new File([`%PDF-1.7\n${text}`], name, { type: 'application/pdf' }));
  return form;
};
const page = async (id: string) =>
  json<{ draft: { filename: string; fields: DraftFields }; readings: ReadingInfo[] }>(
    await send('GET', `/laimon/drafts/${id}`)
  );

async function readContract(): Promise<string> {
  const form = pdf('glencore', 'P118317.pdf');
  form.set('kind', 'purchase_contract');
  const res = await send('POST', '/laimon/extract', form);
  expect(res.status).toBe(201);
  return (await json<{ draftId: string }>(res)).draftId;
}

/** A purchase contract Claude drafted from a PDF in the chat: read once, no file yet. */
async function claudeDraft(): Promise<string> {
  const fields = '{"endDate":{"value":"April 2019","confidence":0.7,"evidence":null}}';
  await x.db.execute(
    `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
     VALUES ('drf_c', 'org_hedgile', 'u1', 'purchase_contract', 'draft', 'c.pdf', $1)`,
    [fields]
  );
  await x.db.execute(
    `INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, kind, fields)
     VALUES ('drr_c1', 'org_hedgile', 'drf_c', 1, 'claude', 'u1', 'purchase_contract', $1)`,
    [fields]
  );
  return 'drf_c';
}

describe('replacing the PDF of a draft', () => {
  it('with Laimon: the new PDF is read again as the next version, and the draft shows its name', async () => {
    const id = await readContract();
    const res = await send('POST', `/laimon/drafts/${id}/file`, pdf('second', 'Glencore v2.pdf'));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await json(res)).toMatchObject({
      ok: true,
      replaced: true,
      reread: { mode: 'laimon', version: 2 },
    });
    expect(seen).toHaveLength(2);
    const after = await page(id);
    expect(after.draft.filename).toBe('Glencore v2.pdf');
    expect(after.readings.map((r) => [r.version, r.source])).toEqual([
      [1, 'laimon'],
      [2, 'laimon'],
    ]);
    const file = await send('GET', `/laimon/drafts/${id}/file`);
    expect(await file.text()).toBe('%PDF-1.7\nsecond');
  });

  it('without Laimon: the answer is the sentence to ask Claude to read the new PDF', async () => {
    await setup(null);
    const id = await claudeDraft();
    // the first PDF is the one Claude already read in the chat: nothing to read again
    const first = await send('POST', `/laimon/drafts/${id}/file`, pdf('one', 'c.pdf'));
    expect(await json(first)).toEqual({ ok: true, replaced: false, reread: null });
    const second = await send('POST', `/laimon/drafts/${id}/file`, pdf('two', 'other.pdf'));
    expect(await json(second)).toEqual({
      ok: true,
      replaced: true,
      reread: {
        mode: 'claude',
        sentence: `Read document ${id} in Hedgile again: its PDF was replaced.`,
      },
    });
    expect(seen).toHaveLength(0);
    expect((await page(id)).draft.filename).toBe('other.pdf');
  });

  it('an uploaded document nobody has read yet is not read again: Claude reads it when asked', async () => {
    const up = await send('POST', '/laimon/documents', pdf('one', 'a.pdf'));
    const { id } = await json<{ id: string }>(up);
    const res = await send('POST', `/laimon/drafts/${id}/file`, pdf('two', 'b.pdf'));
    expect(await json(res)).toEqual({ ok: true, replaced: true, reread: null });
    expect(seen).toHaveLength(0);
  });

  it('when Laimon cannot read the new PDF, the PDF stays replaced and the answer says so', async () => {
    await setup('sk-test', 1);
    const id = await readContract();
    const res = await send('POST', `/laimon/drafts/${id}/file`, pdf('second', 'v2.pdf'));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ ok: true, replaced: true, reread: { mode: 'failed' } });
    expect(await (await send('GET', `/laimon/drafts/${id}/file`)).text()).toBe('%PDF-1.7\nsecond');
    expect((await page(id)).readings).toHaveLength(1);
  });
});
