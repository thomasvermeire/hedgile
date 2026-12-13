/** The weights fields of the invoice kinds through Claude and the draft's hand-edit route. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith, type Setup } from '../../checks/test-support';
import { fixtureResponse } from '../../laimon/specimens';
import { call } from '../../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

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

const draft = (kind: string, over: Record<string, string | null> = {}) => {
  const fields = fixtureResponse(kind);
  for (const [name, value] of Object.entries(over)) {
    fields[name] = { value, confidence: value === null ? 0 : 0.9, evidence: value };
  }
  return h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
    kind,
    fileName: 'GLN-PI-2018-0412.pdf',
    fields,
  });
};

describe('invoice drafts with weights', () => {
  it('AC1 AC2 list_document_kinds lists the weight fields and their line formats on both invoice kinds', async () => {
    const res = await h.callTool<{
      kinds: { id: string; instructions: string; fields: { name: string }[] }[];
    }>(ann, 'list_document_kinds');
    for (const id of ['provisional_invoice', 'final_invoice']) {
      const kind = res.data.kinds.find((k) => k.id === id)!;
      const names = kind.fields.map((f) => f.name);
      for (const n of ['weightLines', 'totalWmt', 'moisturePct', 'dmt', 'containedMetals']) {
        expect(names, `${id} ${n}`).toContain(n);
      }
      expect(kind.instructions).toMatch(/element \| grade % \| contained quantity \| unit/);
    }
  });

  it('AC1 AC3 a provisional invoice reading with the weights is saved as read', async () => {
    const res = await draft('provisional_invoice');
    expect(res.isError, res.text).toBe(false);
    const row = await s.t.db.first<{ fields: Record<string, { value: string | null }> }>(
      'SELECT fields FROM extraction_drafts WHERE id = $1',
      [res.data.draftId]
    );
    expect(row?.fields.totalWmt?.value).toBe('1826.87200');
    expect(row?.fields.containedMetals?.value?.split('\n')).toHaveLength(2);
  });

  it('AC1 AC2 a malformed weight or contained metal line is refused with the line named, nothing saved', async () => {
    const weights = await draft('provisional_invoice', { weightLines: 'QNVU | WMT | heavy' });
    expect(weights.isError).toBe(true);
    expect(weights.text).toMatch(/Weight line 1.*not a number/);
    const metals = await draft('final_invoice', { containedMetals: 'Ni | 38.70 | 367.6' });
    expect(metals.isError).toBe(true);
    expect(metals.text).toMatch(/Contained metal line 1/);
    const rows = await s.t.db.first<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM extraction_drafts'
    );
    expect(rows?.n).toBe(0);
  });

  it('AC4 a hand edit of the lines is kept on the draft and marked edited; a malformed edit is a 400', async () => {
    const id = (await draft('provisional_invoice')).data.draftId;
    const post = (values: Record<string, string>) =>
      call(s.t.app, s.t.env, 'POST', `/api/laimon/drafts/${id}/fields`, {
        cookie: s.cookie,
        body: { values },
      });
    const bad = await post({ containedMetals: 'Ni | 38.70' });
    expect(bad.status).toBe(400);
    const ok = await post({ weightLines: 'QNVU/RNOU containers | WMT | 1826.87200', dmt: '950.1' });
    expect(ok.status).toBe(200);
    const row = await s.t.db.first<{
      fields: Record<string, { value: string | null; edited?: boolean }>;
    }>('SELECT fields FROM extraction_drafts WHERE id = $1', [id]);
    expect(row?.fields.weightLines).toMatchObject({
      value: 'QNVU/RNOU containers | WMT | 1826.87200',
      edited: true,
    });
    expect(row?.fields.dmt?.value).toBe('950.1');
    expect(row?.fields.containedMetals?.edited).toBeUndefined();
  });
});
