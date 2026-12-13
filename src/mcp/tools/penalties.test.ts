/**
 * The impurity penalty schedule through Claude: the Aurelion specimen contract is read through
 * create_document_draft, the rows are confirmed into a contract and get_contract returns them.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { sampleContractConfirmBody } from '../../contracts/test-support';
import { parsePenaltyLines } from '../../laimon/contract-draft';
import { aurelionResponse } from '../../laimon/specimens';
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

interface Row {
  lineNo: number;
  elements: string;
  unit: string;
  freeLimit: string;
  step: string;
  ratePerStep: string;
  currency: string;
  rateBasis: string;
  rejectionLimit: string | null;
  proRata: boolean;
  cap: string | null;
}

/** The 8 rows of the story's table: element, unit, free limit, rate per step, step, rejection limit. */
const table: [string, string, string, string, string, string][] = [
  ['As', 'pct', '0.2', '3', '0.1', '0.5'],
  ['Sb', 'pct', '0.05', '1.5', '0.01', '0.1'],
  ['Bi', 'pct', '0.02', '2', '0.01', '0.05'],
  ['Pb+Zn', 'pct', '3', '1.5', '1', '5'],
  ['Hg', 'ppm', '10', '0.25', '1', '30'],
  ['Cl', 'ppm', '500', '1', '100', '1000'],
  ['F', 'ppm', '300', '1.5', '100', '600'],
  ['Cd', 'pct', '0.02', '1', '0.01', '0.05'],
];

describe('impurity penalties through Claude', () => {
  it('AC2 reading the Aurelion contract fills all 8 penalty rows, and confirming stores them on the contract', async () => {
    const form = new FormData();
    form.set('file', new File(['%PDF-1.7\nAMT-CC-2026-0417'], 'AMT-CC-2026-0417.pdf'));
    const up = await call(s.t.app, s.t.env, 'POST', '/api/laimon/documents', {
      cookie: s.cookie,
      body: form,
    });
    expect(up.status).toBe(201);
    const { id: documentId } = (await up.json()) as { id: string };

    const kinds = await h.callTool<{
      kinds: { id: string; instructions: string; fields: { name: string }[] }[];
    }>(ann, 'list_document_kinds');
    const kind = kinds.data.kinds.find((k) => k.id === 'purchase_contract')!;
    expect(kind.fields.map((f) => f.name)).toContain('penalties');
    expect(kind.instructions).toMatch(
      /Impurity Penalties|impurity \(deleterious element\) penalty/
    );

    const read = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
      kind: 'purchase_contract',
      documentId,
      fileName: 'AMT-CC-2026-0417.pdf',
      fields: aurelionResponse(),
    });
    expect(read.isError, read.text).toBe(false);
    const stored = await s.t.db.first<{ fields: Record<string, { value: string | null }> }>(
      'SELECT fields FROM extraction_drafts WHERE id = $1',
      [read.data.draftId]
    );
    const parsed = parsePenaltyLines(stored?.fields.penalties?.value);
    expect(parsed.unreadable).toEqual([]);
    expect(parsed.lines.map((l) => l.elements)).toEqual(table.map((r) => r[0]));
    // as printed ("0.20", "3.00"): the same figures
    expect(
      parsed.lines.map((l) => [l.freeLimit, l.step, l.ratePerStep, l.rejectionLimit].map(Number))
    ).toEqual(table.map((r) => [r[2], r[4], r[3], r[5]].map(Number)));

    // the person confirms: the rows go through the confirm form's names into the contract
    const body = sampleContractConfirmBody({
      partnerId: 'bp_glencore',
      penalties: parsed.lines.map((l) => ({ ...l, itemLineNo: '' })),
    });
    const done = await call(
      s.t.app,
      s.t.env,
      'POST',
      `/api/laimon/drafts/${read.data.draftId}/confirm`,
      {
        cookie: s.cookie,
        body,
      }
    );
    expect(done.status, await done.clone().text()).toBe(201);
    const { id } = (await done.json()) as { id: string };

    const got = await h.callTool<{ contract: { penalties: Row[] } }>(ann, 'get_contract', {
      contract: id,
    });
    expect(got.isError, got.text).toBe(false);
    const rows = got.data.contract.penalties;
    expect(rows).toHaveLength(8);
    expect(
      rows.map((r) => [r.elements, r.unit, r.freeLimit, r.ratePerStep, r.step, r.rejectionLimit])
    ).toEqual(table);
    expect(rows.every((r) => r.currency === 'USD' && r.rateBasis === 'dmt' && !r.proRata)).toBe(
      true
    );
    expect(rows.every((r) => r.cap === null)).toBe(true);
  });

  it('AC2 a malformed penalty line is refused with the line named, nothing is saved', async () => {
    const fields = aurelionResponse();
    fields.penalties = {
      value: 'As | % | 0.20 | 0 | 3.00 | USD | dmt | 0.50 | no |',
      confidence: 0.9,
      evidence: null,
    };
    const res = await h.callTool(ann, 'create_document_draft', {
      kind: 'purchase_contract',
      fileName: 'a.pdf',
      fields,
    });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/Penalty line 1.*step "0" is not a number above 0/);
  });

  it('AC3 get_contract returns the penalty rows; a contract without a penalty clause has none, no error', async () => {
    const { contractId } = await createSpecimen(s);
    const none = await h.callTool<{ contract: { penalties: Row[] } }>(ann, 'get_contract', {
      contract: contractId,
    });
    expect(none.isError, none.text).toBe(false);
    expect(none.data.contract.penalties).toEqual([]);
    const put = await call(s.t.app, s.t.env, 'GET', `/api/contracts/${contractId}`, {
      cookie: s.cookie,
    });
    const detail = (await put.json()) as Record<string, unknown>;
    const update = await call(s.t.app, s.t.env, 'PUT', `/api/contracts/${contractId}`, {
      cookie: s.cookie,
      body: {
        ...sampleContractConfirmBody(),
        charges: undefined,
        penalties: [
          {
            elements: 'As',
            unit: 'pct',
            freeLimit: '0.20',
            step: '0.10',
            ratePerStep: '3.00',
            rejectionLimit: '0.50',
          },
        ],
        number: detail.number,
      },
    });
    expect(update.status, await update.clone().text()).toBe(200);
    const some = await h.callTool<{ contract: { penalties: Row[] } }>(ann, 'get_contract', {
      contract: contractId,
    });
    expect(some.data.contract.penalties).toMatchObject([
      { lineNo: 1, elements: 'As', unit: 'pct', freeLimit: '0.2', ratePerStep: '3' },
    ]);
  });
});
