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
import { snapshotValue, type SnapshotInputs } from '../snapshots/model';
import { call } from '../test/context';

/**
 * A charge deducted and a charge added on the sample contract (NWW 50 000 kg, NDW 27 000 kg,
 * Ni 40 % at 75 % payable, 12 000 per mt):
 *   S&H   80 per WMT, deducted = 50 WMT x 80 = 4 000.00 off the price
 *   PREM  10 per DMT, added    = 27 DMT x 10 =   270.00 on the price
 *   metals 97 200; charges deducted net 3 730.00; fixed 1 500; freight 250
 *   total 97 200 - 3 730 - 1 500 + 250 = 92 220.00; provisional 90 % = 82 998.00; final balance 9 222.00
 */
const charges = [
  { code: 'S&H', description: 'Shipping and handling', amountPerWmt: '80', unitBasis: 'wmt' },
  {
    code: 'PREM',
    description: 'Premium',
    amountPerWmt: '10',
    unitBasis: 'dmt',
    direction: 'add',
  },
];

describe('charges deducted from or added to the price', () => {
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
  async function invoice(overrides: Record<string, unknown> = {}): Promise<Invoice> {
    const id = await createId('/api/invoices', {
      contractId,
      deliveryId,
      kind: 'provisional',
      invoiceDate: '2019-03-15',
      lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' }],
      ...overrides,
    });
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

  it('AC1: each charge stores its direction with a positive unit cost; a charge without one is deducted', async () => {
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    expect(detail.charges.map((c) => [c.code, c.amountPerWmt, c.direction])).toEqual([
      ['S&H', '80', 'deduct'],
      ['PREM', '10', 'add'],
    ]);
    const negative = await post(
      '/api/contracts',
      sampleContract({ charges: [{ code: 'PREM', amountPerWmt: '-10', direction: 'add' }] })
    );
    expect(negative.status).toBe(400);
    const unknown = await post(
      '/api/contracts',
      sampleContract({ charges: [{ code: 'PREM', amountPerWmt: '10', direction: 'credit' }] })
    );
    expect(unknown.status).toBe(400);
  });

  it('AC1: a charge stored before directions existed reads as deducted', async () => {
    await s.t.db.execute(
      `UPDATE contract_charges SET direction = DEFAULT WHERE contract_id = $1 AND code = 'PREM'`,
      [contractId]
    );
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    expect(detail.charges.find((c) => c.code === 'PREM')?.direction).toBe('deduct');
  });

  it('AC3: the provisional invoice subtracts the deducted charge and adds the added one, and keeps each direction', async () => {
    const inv = await invoice();
    expect(inv.charges.map((c) => [c.code, c.unitBasis, c.direction, c.amount])).toEqual([
      ['S&H', 'wmt', 'deduct', '4000'],
      ['PREM', 'dmt', 'add', '270'],
    ]);
    expect(inv).toMatchObject({
      metalsTotal: '97200',
      chargesTotal: '3730',
      total: '92220',
      invoicedPct: '90',
      amountDue: '82998',
    });
    const res = await get(
      `/api/provenance?objectType=invoice&objectId=${inv.id}&field=charge:PREM`
    );
    expect(JSON.stringify(await res.json())).toContain('added to the invoice');
  });

  it('AC3: the final invoice does the same and deducts the provisional amount', async () => {
    const provisional = await invoice();
    const final = await invoice({ kind: 'final', settlesInvoiceId: provisional.id });
    expect(final.charges.map((c) => [c.code, c.direction, c.amount])).toEqual([
      ['S&H', 'deduct', '4000'],
      ['PREM', 'add', '270'],
    ]);
    expect(final).toMatchObject({
      total: '92220',
      provisionalPaid: '82998',
      amountDue: '9222',
    });
  });

  it('AC3: an added charge per lb of payable metal is added on its own basis', async () => {
    const lb = await createSampleContract(s, {
      charges: [
        {
          code: 'BON',
          amountPerWmt: '0.5',
          unitBasis: 'payable_lb',
          element: 'Ni',
          direction: 'add',
        },
      ],
    });
    const detail = await json<ContractDetail>(await get(`/api/contracts/${lb}`));
    const callOff = await createId('/api/call-offs', {
      contractId: lb,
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
    const inv = await invoice({ contractId: lb, deliveryId: delivery });
    // 8 100 kg payable Ni = 17 857.443222 lb x 0.5 = 8 928.72 added
    expect(inv.charges[0]).toMatchObject({ direction: 'add', amount: '8928.72' });
    expect(inv).toMatchObject({ chargesTotal: '-8928.72', total: '104878.72' });
  });

  it('AC4: the three-way match uses the signed charges, so an invoice with an added charge matches', async () => {
    const inv = await invoice();
    const m = await json<ThreeWayMatch>(await get(`/api/checks/invoices/${inv.id}/three-way`));
    const row = (key: string) => m.rows.find((r) => r.key === key);
    expect(row('chargesTotal')).toMatchObject({ expected: '3730', status: 'ok' });
    expect(row('charge:S&H')).toMatchObject({ contract: '80', invoice: '80', status: 'ok' });
    expect(row('charge:PREM')).toMatchObject({ contract: '+10', invoice: '+10', status: 'ok' });
  });

  it('AC4: an invoice that deducts a charge the contract adds is flagged', async () => {
    const inv = await invoice({
      charges: [
        { code: 'S&H', amountPerWmt: '80' },
        { code: 'PREM', amountPerWmt: '10', direction: 'deduct' },
      ],
    });
    // 4 000 + 270 deducted instead of 4 000 - 270
    expect(inv.chargesTotal).toBe('4270');
    const m = await json<ThreeWayMatch>(await get(`/api/checks/invoices/${inv.id}/three-way`));
    const row = (key: string) => m.rows.find((r) => r.key === key);
    expect(row('chargesTotal')).toMatchObject({ expected: '3730', status: 'flagged' });
    expect(row('charge:PREM')).toMatchObject({ status: 'flagged' });
  });

  it('AC4: the value snapshot adds the added charge, the same total as the invoice', async () => {
    const inputs: SnapshotInputs = {
      nwwKg: '50000',
      h2oPct: '46',
      penalties: '0',
      metals: [{ element: 'Ni', assayPct: '40', payablePct: '75', priceKg: '12' }],
      charges: [
        { code: 'S&H', amountPerWmt: '80', unitBasis: 'wmt' },
        { code: 'PREM', amountPerWmt: '10', unitBasis: 'dmt', direction: 'add' },
      ],
      fixedCosts: '1500',
      freightReimbursement: '250',
      sources: { quantity: 'q', quality: 'q', price: 'p' },
    };
    // non-metal: -4 000 + 270 - 1 500 + 250 = -4 980
    expect(snapshotValue(inputs)).toEqual({
      metalValue: '97200.00',
      nonMetalValue: '-4980.00',
      totalValue: '92220.00',
    });
    // the invoice event's stored snapshot carries the direction and the invoice's own total
    const inv = await invoice();
    const snaps = await json<{
      snapshots: { event: string; totalValue: string; inputs: SnapshotInputs }[];
    }>(await get(`/api/snapshots/contracts/${contractId}`));
    const atInvoice = snaps.snapshots.find((x) => x.event === 'provisional_invoice');
    expect(atInvoice?.inputs.charges.find((c) => c.code === 'PREM')?.direction).toBe('add');
    expect(inv.total).toBe('92220');
    expect(atInvoice?.totalValue).toBe('92220.00');
  });
});
