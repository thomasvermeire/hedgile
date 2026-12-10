/**
 * The purchase contract kind through Claude: the fields list_document_kinds shows, and what
 * create_document_draft accepts or refuses (repeatable charge, pricing and analysis lines).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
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

const newFields = [
  'ourReference',
  'theirReference',
  'startDate',
  'endDate',
  'deliveryDate',
  'expectedDeliveryMonth',
  'expectedShipmentMonth',
  'quantityBasis',
  'quantityBasisElement',
  'tolerancePct',
  'toleranceOption',
  'provisionalPct',
  'paymentDaysProvisional',
  'paymentDaysFinal',
  'charges',
  'pricingLines',
  'contractualAnalysis',
];

const draft = (over: Record<string, string | null> = {}) => {
  const fields = fixtureResponse('purchase_contract');
  for (const [name, value] of Object.entries(over)) {
    fields[name] = { value, confidence: value === null ? 0 : 0.9, evidence: value };
  }
  return h.callTool<{ draftId: string; links: { status: string; contract?: { id: string } } }>(
    ann,
    'create_document_draft',
    { kind: 'purchase_contract', fileName: 'P118317.pdf', fields }
  );
};

describe('the purchase contract kind', () => {
  it('AC1: list_document_kinds lists every new contract field and the reading conventions', async () => {
    const res = await h.callTool<{
      kinds: { id: string; instructions: string; fields: { name: string; label: string }[] }[];
    }>(ann, 'list_document_kinds');
    expect(res.isError, res.text).toBe(false);
    const kind = res.data.kinds.find((k) => k.id === 'purchase_contract')!;
    const names = kind.fields.map((f) => f.name);
    for (const name of newFields) expect(names, name).toContain(name);
    expect(kind.instructions).toMatch(/15th of that month/);
    expect(kind.instructions).toMatch(/latest date in the contract/);
    expect(kind.instructions).toMatch(/YOUR REFERENCE NO/);
    expect(kind.instructions).toMatch(/SALES CONTRACT NO/);
    expect(kind.instructions).toMatch(/never copied/);
    expect(kind.instructions).toMatch(/name \| unit cost \| unit basis \| currency/);
    expect(kind.instructions).toMatch(/reference \| kind \| payable %/);
  });

  it('AC1: create_document_draft accepts the new fields with repeatable charge and pricing lines', async () => {
    const res = await draft();
    expect(res.isError, res.text).toBe(false);
    const read = await s.t.db.first<{ fields: Record<string, { value: string | null }> }>(
      'SELECT fields FROM extraction_drafts WHERE id = $1',
      [res.data.draftId]
    );
    expect(read?.fields.charges?.value?.split('\n')).toHaveLength(2);
    expect(read?.fields.pricingLines?.value?.split('\n')).toHaveLength(4);
    expect(read?.fields.ourReference?.value).toBe('P118317');
    expect(read?.fields.theirReference?.value).toBe('54917731');
  });

  it('AC1: a malformed charge, pricing or analysis line is refused with the line named, nothing is saved', async () => {
    const charge = await draft({ charges: 'Treatment | cheap | WMT | USD' });
    expect(charge.isError).toBe(true);
    expect(charge.text).toMatch(/Charge line 1.*not a number/);
    const pricing = await draft({ pricingLines: 'LME Nickel | final | 70 | sometimes' });
    expect(pricing.isError).toBe(true);
    expect(pricing.text).toMatch(/Pricing line 1.*QP rule "sometimes"/);
    const analysis = await draft({ contractualAnalysis: 'Ni | high | low' });
    expect(analysis.isError).toBe(true);
    expect(analysis.text).toMatch(/Analysis line 1/);
    const date = await draft({ endDate: '30/04/2019' });
    expect(date.isError).toBe(true);
    expect(date.text).toMatch(/endDate/);
    const rows = await s.t.db.first<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM extraction_drafts WHERE kind = 'purchase_contract'"
    );
    expect(rows?.n).toBe(0);
  });

  it('a draft that prints P118317 as our number is linked to the contract that holds it as our_reference', async () => {
    const { contractId } = await createSpecimen(s);
    await s.t.db.execute(
      "UPDATE contracts SET external_number = '54917731', our_reference = 'P118317' WHERE id = $1",
      [contractId]
    );
    const res = await draft();
    expect(res.isError, res.text).toBe(false);
    expect(res.data.links.status).toBe('proposed');
    expect(res.data.links.contract?.id).toBe(contractId);
  });
});
