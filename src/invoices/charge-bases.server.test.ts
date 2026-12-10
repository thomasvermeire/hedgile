import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSampleContract,
  json,
  sampleContract,
  setupApp,
  type Setup,
} from '../contracts/test-support';
import type { ContractDetail } from '../contracts/contracts';
import type { Invoice } from './invoices';
import type { ThreeWayMatch } from '../checks/three-way';
import { snapshotValue } from '../snapshots/model';
import type { SnapshotInputs } from '../snapshots/model';
import { call } from '../test/context';

/**
 * Charges with a unit basis on the sample contract (NWW 50 000 kg, NDW 27 000 kg, Ni 40 % at 75 %
 * payable = 8 100 kg = 17 857.443222 lb at 2.20462262):
 *   S&H  80  per WMT        = 50 WMT x 80            = 4 000.00
 *   TC   35  per DMT        = 27 DMT x 35            =   945.00
 *   REF  0.5 per lb payable Ni = 17 857.443222 x 0.5 = 8 928.72 (8 928.721611)
 *   charges 13 873.72; metals 97 200 (Ni at 12 000 per mt); fixed 1 500; freight 250
 *   total 82 076.28; provisional 90 % = 73 868.65; final balance 82 076.28 - 73 868.65 = 8 207.63
 */
const charges = [
  { code: 'S&H', description: 'Shipping and handling', amountPerWmt: '80', unitBasis: 'wmt' },
  { code: 'TC', description: 'Treatment charge', amountPerWmt: '35', unitBasis: 'dmt' },
  {
    code: 'REF',
    description: 'Refining',
    amountPerWmt: '0.5',
    unitBasis: 'payable_lb',
    element: 'Ni',
  },
];

describe('charges by unit basis', () => {
  let s: Setup;
  let contractId: string;
  let deliveryId: string;
  const post = (path: string, body: unknown) =>
    call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  async function createId(path: string, body: unknown): Promise<string> {
    const res = await post(path, body);
    if (res.status !== 201) throw new Error(`${path}: ${await res.text()}`);
    return (await json<{ id: string }>(res)).id;
  }
  const invoiceBody = (overrides: Record<string, unknown> = {}) => ({
    contractId,
    deliveryId,
    kind: 'provisional',
    invoiceDate: '2019-03-15',
    lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' }],
    ...overrides,
  });
  async function invoice(overrides: Record<string, unknown> = {}): Promise<Invoice> {
    const id = await createId('/api/invoices', invoiceBody(overrides));
    return json<Invoice>(await get(`/api/invoices/${id}`));
  }

  beforeEach(async () => {
    s = await setupApp();
    contractId = await createSampleContract(s, { charges });
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    const callOffId = await createId('/api/call-offs', {
      contractId,
      itemId: detail.items[0]?.id,
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2019-02-01',
    });
    deliveryId = await createId('/api/deliveries', { callOffId, deliveryDate: '2019-03-01' });
    await createId('/api/lots', {
      deliveryId,
      nww: '50000',
      h2oPct: '46',
      deliveryDate: '2019-03-05',
      storageLocationId: 'sloc_hedgile_hk_main',
      elements: [{ element: 'Ni', percentage: '40' }],
    });
  });

  it('AC1 charge lines are stored on the contract with unit cost, unit basis, element and currency', async () => {
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    expect(detail.charges).toEqual([
      {
        code: 'S&H',
        description: 'Shipping and handling',
        amountPerWmt: '80',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: null,
        currency: 'USD',
      },
      {
        code: 'TC',
        description: 'Treatment charge',
        amountPerWmt: '35',
        unitBasis: 'dmt',
        direction: 'deduct',
        element: null,
        currency: 'USD',
      },
      {
        code: 'REF',
        description: 'Refining',
        amountPerWmt: '0.5',
        unitBasis: 'payable_lb',
        direction: 'deduct',
        element: 'Ni',
        currency: 'USD',
      },
    ]);
  });

  it('AC1 a charge without a basis is per WMT in the contract currency, and a per lb charge needs its element', async () => {
    const plain = await createSampleContract(s, {
      charges: [{ code: 'S&H', amountPerWmt: '80' }],
    });
    const detail = await json<ContractDetail>(await get(`/api/contracts/${plain}`));
    expect(detail.charges[0]).toMatchObject({ unitBasis: 'wmt', element: null, currency: 'USD' });

    const res = await post(
      '/api/contracts',
      sampleContract({ charges: [{ code: 'REF', amountPerWmt: '1', unitBasis: 'payable_lb' }] })
    );
    expect(res.status).toBe(400);
    const wrongCurrency = await post(
      '/api/contracts',
      sampleContract({ charges: [{ code: 'S&H', amountPerWmt: '1', currency: 'EUR' }] })
    );
    expect(wrongCurrency.status).toBe(400);
  });

  it('AC2 the provisional invoice deducts each charge by its unit basis (WMT, DMT, lb payable)', async () => {
    const inv = await invoice();
    expect(inv.charges.map((c) => [c.code, c.unitBasis, c.element, c.amount])).toEqual([
      ['S&H', 'wmt', null, '4000'],
      ['TC', 'dmt', null, '945'],
      ['REF', 'payable_lb', 'Ni', '8928.72'],
    ]);
    expect(inv).toMatchObject({
      metalsTotal: '97200',
      chargesTotal: '13873.72',
      total: '82076.28',
    });
  });

  it('AC2 the final invoice deducts each charge by its unit basis', async () => {
    const inv = await invoice({ kind: 'final' });
    expect(inv.charges.map((c) => c.amount)).toEqual(['4000', '945', '8928.72']);
    expect(inv).toMatchObject({ chargesTotal: '13873.72', total: '82076.28' });
  });

  it('AC2 the provenance of a charge names its basis, and the value snapshot uses the same charges', async () => {
    const inv = await invoice();
    const res = await get(`/api/provenance?objectType=invoice&objectId=${inv.id}&field=charge:REF`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain('per lb payable Ni');
    const inputs: SnapshotInputs = {
      nwwKg: '50000',
      h2oPct: '46',
      penalties: '0',
      metals: [{ element: 'Ni', assayPct: '40', payablePct: '75', priceKg: '12' }],
      charges: charges.map((c) => ({
        code: c.code,
        amountPerWmt: c.amountPerWmt,
        unitBasis: c.unitBasis as 'wmt',
        element: c.element ?? null,
      })),
      fixedCosts: '1500',
      freightReimbursement: '250',
      sources: { quantity: 'q', quality: 'q', price: 'p' },
    };
    // metal 97 200.00; non-metal -(4 000 + 945 + 8 928.721611) - 1 500 + 250 = -15 123.72
    expect(snapshotValue(inputs)).toEqual({
      metalValue: '97200.00',
      nonMetalValue: '-15123.72',
      totalValue: '82076.28',
    });
  });

  it('AC3 the provisional invoice uses the contract provisional %', async () => {
    const inv = await invoice();
    expect(inv.invoicedPct).toBe('90');
    expect(inv.amountDue).toBe('73868.65');
    const other = await createSampleContract(s, { charges, provisionalPct: '80' });
    const detail = await json<ContractDetail>(await get(`/api/contracts/${other}`));
    const callOff = await createId('/api/call-offs', {
      contractId: other,
      itemId: detail.items[0]?.id,
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2019-02-01',
    });
    const delivery = await createId('/api/deliveries', {
      callOffId: callOff,
      deliveryDate: '2019-03-01',
    });
    await createId('/api/lots', {
      deliveryId: delivery,
      nww: '50000',
      h2oPct: '46',
      deliveryDate: '2019-03-05',
      storageLocationId: 'sloc_hedgile_hk_main',
      elements: [{ element: 'Ni', percentage: '40' }],
    });
    const at80 = await invoice({ contractId: other, deliveryId: delivery });
    expect(at80.invoicedPct).toBe('80');
    expect(at80.amountDue).toBe('65661.02');
  });

  it('AC3 the final invoice deducts the provisional amount', async () => {
    const provisional = await invoice();
    const final = await invoice({ kind: 'final', settlesInvoiceId: provisional.id });
    expect(final).toMatchObject({
      total: '82076.28',
      provisionalPaid: '73868.65',
      amountDue: '8207.63',
    });
  });

  it('AC4 the three-way match uses the same charges and provisional %', async () => {
    const inv = await invoice();
    const m = await json<ThreeWayMatch>(await get(`/api/checks/invoices/${inv.id}/three-way`));
    const row = (key: string) => m.rows.find((r) => r.key === key);
    expect(row('chargesTotal')).toMatchObject({ expected: '13873.72', status: 'ok' });
    expect(row('charge:S&H')).toMatchObject({ label: 'S&H per WMT', status: 'ok' });
    expect(row('charge:TC')).toMatchObject({ label: 'TC per DMT', status: 'ok' });
    expect(row('charge:REF')).toMatchObject({ label: 'REF per lb payable Ni', status: 'ok' });
    expect(row('invoicedPct')).toMatchObject({ expected: '90', status: 'ok' });
  });

  it('AC4 the three-way match flags an invoice whose charges use another basis than the contract', async () => {
    const inv = await invoice({
      charges: [
        { code: 'S&H', amountPerWmt: '80' },
        { code: 'TC', amountPerWmt: '35' },
        { code: 'REF', amountPerWmt: '0.5', unitBasis: 'wmt' },
      ],
    });
    const m = await json<ThreeWayMatch>(await get(`/api/checks/invoices/${inv.id}/three-way`));
    const total = m.rows.find((r) => r.key === 'chargesTotal');
    expect(total).toMatchObject({ expected: '13873.72', status: 'flagged' });
  });
});
