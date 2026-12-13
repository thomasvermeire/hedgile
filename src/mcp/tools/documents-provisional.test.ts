/** The provisional_invoice kind through Claude: list_document_kinds and create_document_draft. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith, type Setup } from '../../checks/test-support';
import { fixtureResponse } from '../../laimon/specimens';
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

describe('the provisional invoice kind through Claude', () => {
  it('AC1 list_document_kinds returns provisional_invoice with the header fields and the reading instructions', async () => {
    const res = await h.callTool<{
      kinds: { id: string; instructions: string; fields: { name: string }[] }[];
    }>(ann, 'list_document_kinds');
    expect(res.isError, res.text).toBe(false);
    const kind = res.data.kinds.find((k) => k.id === 'provisional_invoice')!;
    expect(kind.fields.map((f) => f.name)).toEqual(
      expect.arrayContaining([
        'invoiceNumber',
        'dueDate',
        'pricingMonth',
        'incoterm',
        'contractNumberLabel',
        'paymentReference',
      ])
    );
    expect(kind.instructions).toMatch(
      /PROVISIONAL INVOICE is a provisional_invoice, never a proforma_invoice/
    );
    const proforma = res.data.kinds.find((k) => k.id === 'proforma_invoice')!;
    expect(proforma.instructions).toMatch(/only for a document titled PROFORMA INVOICE/);
  });

  it('AC2 create_document_draft saves GLN-PI-2018-0412 as a provisional_invoice draft', async () => {
    const res = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
      kind: 'provisional_invoice',
      fileName: 'GLN-PI-2018-0412.pdf',
      fields: fixtureResponse('provisional_invoice'),
    });
    expect(res.isError, res.text).toBe(false);
    const row = await s.t.db.first<{ kind: string; fields: Record<string, { value: string }> }>(
      'SELECT kind, fields FROM extraction_drafts WHERE id = $1',
      [res.data.draftId]
    );
    expect(row?.kind).toBe('provisional_invoice');
    expect(row?.fields.dueDate?.value).toBe('2018-12-25');
  });

  it('AC2 create_document_draft turns bracket amounts into negatives and refuses a malformed money line naming it', async () => {
    const fields = fixtureResponse('provisional_invoice');
    const printed = {
      ...fields,
      chargeLines: {
        value:
          'Shipping & Handling | $/WMT | 80.00000 | (146,149.76) |\nDelivery costs | | | | final',
        confidence: 0.9,
        evidence: null,
      },
      totalValue: { value: '2,185,755.86', confidence: 0.9, evidence: null },
    };
    const ok = await h.callTool<{ draftId: string }>(ann, 'create_document_draft', {
      kind: 'provisional_invoice',
      fileName: 'a.pdf',
      fields: printed,
    });
    expect(ok.isError, ok.text).toBe(false);
    const row = await s.t.db.first<{ fields: Record<string, { value: string }> }>(
      'SELECT fields FROM extraction_drafts WHERE id = $1',
      [ok.data.draftId]
    );
    expect(row?.fields.chargeLines?.value).toBe(
      'Shipping & Handling | $/WMT | 80.00000 | -146149.76 |\nDelivery costs |  |  |  | final'
    );
    expect(row?.fields.totalValue?.value).toBe('2185755.86');

    const bad = await h.callTool(ann, 'create_document_draft', {
      kind: 'final_invoice',
      fileName: 'b.pdf',
      fields: {
        ...fixtureResponse('final_invoice'),
        metalLines: { value: 'Ni | $/MT | many | 70 | 5', confidence: 0.9, evidence: null },
      },
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/metalLines: Metal line 1/);
  });
});
