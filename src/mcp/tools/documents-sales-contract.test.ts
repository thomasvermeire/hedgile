/**
 * The sales contract kind through Claude (story 6b1f1579): what list_document_kinds shows for it and
 * what create_document_draft keeps of a sales contract that does or does not state its delivery terms.
 */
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

type Kind = {
  id: string;
  label: string;
  instructions: string;
  fields: { name: string; label: string }[];
};

describe('list_document_kinds and the sales contract kind', () => {
  it('AC1 lists a sales contract kind with incoterm, incotermPlace, incotermVersion and originCountry and their reading instructions', async () => {
    const res = await h.callTool<{ kinds: Kind[] }>(ann, 'list_document_kinds');
    expect(res.isError, res.text).toBe(false);
    const sales = res.data.kinds.find((k) => k.id === 'sales_contract');
    expect(sales, 'sales_contract kind').toBeDefined();
    const purchase = res.data.kinds.find((k) => k.id === 'purchase_contract')!;
    expect(sales!.label).toMatch(/Sales contract/);
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry']) {
      const field = sales!.fields.find((f) => f.name === name);
      expect(field, name).toBeDefined();
      expect(field).toEqual(purchase.fields.find((f) => f.name === name));
    }
    expect(sales!.instructions).toMatch(
      /incoterm is the Incoterms rule \(EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU or DDP\) and incotermPlace the named place exactly as printed, both taken from the delivery or shipment terms clause/
    );
    expect(sales!.instructions).toMatch(
      /incotermVersion is 2020 or 2010 only when the clause names it/
    );
    expect(sales!.instructions).toMatch(
      /originCountry is the country of origin as printed, taken from the material or origin clause/
    );
    // the roles of a sale
    expect(sales!.fields.map((f) => f.name)).toContain('customer');
    expect(sales!.instructions).toMatch(/counterparty is the buyer, our customer/);
  });

  it('AC4 create_document_draft keeps the values a sales contract does not state as null, never a default', async () => {
    const fields = fixtureResponse('sales_contract');
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry'])
      fields[name] = { value: null, confidence: 0, evidence: null };
    const res = await h.callTool<{ draftId: string; links: unknown }>(
      ann,
      'create_document_draft',
      {
        kind: 'sales_contract',
        fileName: 'S118360.pdf',
        fields,
      }
    );
    expect(res.isError, res.text).toBe(false);
    expect(res.data.links).toBeNull();
    const row = await s.t.db.first<{
      kind: string;
      fields: Record<string, { value: string | null; confidence: number }>;
    }>('SELECT kind, fields FROM extraction_drafts WHERE id = $1', [res.data.draftId]);
    expect(row?.kind).toBe('sales_contract');
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry'])
      expect(row?.fields[name], name).toMatchObject({ value: null, confidence: 0 });
    expect(row?.fields.incoterm).not.toHaveProperty('value', '2020');
    expect(row?.fields.customer?.value).toBe('Traxys Far East Limited');
  });

  it('AC3 create_document_draft refuses a malformed sales contract line like a purchase one', async () => {
    const fields = fixtureResponse('sales_contract');
    fields.pricingLines = { value: 'LME Nickel | final', confidence: 0.9, evidence: null };
    const res = await h.callTool(ann, 'create_document_draft', {
      kind: 'sales_contract',
      fileName: 'S118360.pdf',
      fields,
    });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/the contract fields cannot be read as written/);
  });
});
