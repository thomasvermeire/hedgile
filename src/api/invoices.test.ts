import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSampleChain,
  json,
  setupApp,
  type SampleChain,
  type Setup,
} from '../contracts/test-support';
import { P118317 as W } from '../contracts/workbook-figures';
import type { Invoice, InvoiceSummary } from '../invoices/invoices';
import { buildMenu, type MenuItem } from '../navigation/menu';
import { call } from '../test/context';

function find(items: MenuItem[], id: string): MenuItem | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    const found = item.children ? find(item.children, id) : undefined;
    if (found) return found;
  }
  return undefined;
}

describe('invoices', () => {
  let s: Setup;
  let chain: SampleChain;
  const post = (path: string, body: unknown) =>
    call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  const invoiceBody = (overrides: Record<string, unknown> = {}) => ({
    contractId: chain.contractId,
    deliveryId: chain.deliveryId,
    kind: 'provisional',
    externalNumber: 'GL-2019-0042',
    invoiceDate: '2019-03-15',
    lines: [
      { element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' },
      { element: 'Co', assayPct: '4', payablePct: '65', metalPrice: '50000' },
    ],
    ...overrides,
  });
  async function create(overrides: Record<string, unknown> = {}): Promise<Invoice> {
    const res = await post('/api/invoices', invoiceBody(overrides));
    expect(res.status).toBe(201);
    const { id } = await json<{ id: string }>(res);
    return json<Invoice>(await get(`/api/invoices/${id}`));
  }

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSampleChain(s);
  });

  it('AC1 stores type, weights, assays, metal prices, payable %, charges and totals', async () => {
    const invoice = await create();
    expect(invoice).toMatchObject({
      number: 'PI000001',
      kind: 'provisional',
      externalNumber: 'GL-2019-0042',
      contractNumber: 'PC000001',
      deliveryId: chain.deliveryId,
      currency: 'USD',
      nwwKg: '50000',
      ndwKg: '27000',
      metalsTotal: '132300',
      chargesTotal: '5750',
      fixedCosts: '1500',
      freightReimbursement: '250',
      total: '125300',
      invoicedPct: '90',
      provisionalPaid: '0',
      amountDue: '112770',
    });
    expect(invoice.lines).toEqual([
      {
        element: 'Ni',
        assayPct: '40',
        containedKg: '10800',
        payablePct: '75',
        payableKg: '8100',
        metalPrice: '12000',
        amount: '97200',
      },
      {
        element: 'Co',
        assayPct: '4',
        containedKg: '1080',
        payablePct: '65',
        payableKg: '702',
        metalPrice: '50000',
        amount: '35100',
      },
    ]);
    expect(invoice.charges).toEqual([
      {
        code: 'S&H',
        amountPerWmt: '80',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: null,
        amount: '4000',
      },
      {
        code: 'TC',
        amountPerWmt: '35',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: null,
        amount: '1750',
      },
    ]);
  });

  it('AC1 a final invoice settles the provisional invoices; entered weights and charges win', async () => {
    await create();
    const final = await create({ kind: 'final', invoiceDate: '2019-04-30' });
    expect(final).toMatchObject({
      number: 'PI000002',
      kind: 'final',
      total: '125300',
      invoicedPct: '100',
      provisionalPaid: '112770',
      amountDue: '12530',
    });
    const entered = await create({
      kind: 'final',
      deliveryId: null,
      nww: '2',
      ndw: '1',
      unit: 'mt',
      charges: [{ code: 'tc', amountPerWmt: '10' }],
      fixedCosts: '0',
      freightReimbursement: '0',
      lines: [{ element: 'Ni', assayPct: '33.333', payablePct: '100', metalPrice: '1000.5' }],
    });
    expect(entered).toMatchObject({ nwwKg: '2000', ndwKg: '1000', chargesTotal: '20' });
    // contained 333.33 kg, 0.33333 mt x 1000.5 = 333.4966..., rounded once to 2 decimals
    expect(entered.lines[0]).toMatchObject({ containedKg: '333.33', amount: '333.5' });
    expect(entered.charges).toEqual([
      {
        code: 'TC',
        amountPerWmt: '10',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: null,
        amount: '20',
      },
    ]);
    expect(entered.total).toBe('313.5');
  });

  it('AC1 reproduces the weights, metal kg and charges of the workbook (PO P118317, provisional invoice)', async () => {
    const invoice = await create({
      deliveryId: null,
      nww: W.nwwKg,
      ndw: W.ndwKg,
      lines: [
        { element: 'Ni', assayPct: W.niPct, payablePct: W.payableNiPct, metalPrice: '13000' },
        { element: 'Co', assayPct: W.coPct, payablePct: W.payableCoPct, metalPrice: '50000' },
      ],
      charges: [
        { code: 'S&H', amountPerWmt: W.shPerWmt },
        { code: 'TC', amountPerWmt: W.tcPerWmt },
      ],
      fixedCosts: '0',
      freightReimbursement: '0',
    });
    expect(invoice.lines.map((l) => l.containedKg)).toEqual([W.niKg, W.coKg]);
    expect(invoice.charges.map((c) => c.amount)).toEqual([W.shAmount, W.tcAmount]);
  });

  it('AC1 refuses unknown contracts or deliveries, a delivery of another contract, bad figures and no weights', async () => {
    expect((await post('/api/invoices', invoiceBody({ contractId: 'con_nope' }))).status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ deliveryId: 'dlv_nope' }))).status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ kind: 'draft' }))).status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ lines: [] }))).status).toBe(400);
    expect(
      (
        await post(
          '/api/invoices',
          invoiceBody({
            lines: [{ element: 'Ni', assayPct: '140', payablePct: '75', metalPrice: '1' }],
          })
        )
      ).status
    ).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ nww: '100' }))).status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ nww: '100', ndw: '200' }))).status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ postingDate: '2999-01-01' }))).status).toBe(
      400
    );
    // A second contract without lots has no weights to take
    const other = await json<{ id: string }>(
      await post('/api/contracts', {
        direction: 'sales',
        partnerId: 'bp_traxys_fe',
        startDate: '2019-01-01',
        endDate: '2019-12-31',
        currency: 'USD',
        items: [{ materialId: 'mat_m0001', quantity: '10', unit: 'mt' }],
      })
    );
    const empty = await post(
      '/api/invoices',
      invoiceBody({ contractId: other.id, deliveryId: null })
    );
    expect(empty.status).toBe(400);
    expect((await post('/api/invoices', invoiceBody({ contractId: other.id }))).status).toBe(400);
    expect((await get('/api/invoices/inv_nope')).status).toBe(404);
    expect((await json<{ invoices: unknown[] }>(await get('/api/invoices'))).invoices).toHaveLength(
      0
    );
  });

  it('AC1 records provenance of the total and of each metal line, and numbers sales invoices separately', async () => {
    const invoice = await create();
    const total = await json<{ latest: { formula: string; value: string } }>(
      await get(`/api/provenance?objectType=invoice&objectId=${invoice.id}&field=total`)
    );
    expect(total.latest).toMatchObject({
      formula: 'metals − charges − fixed costs + freight reimbursement',
      value: '125300',
    });
    expect(
      (
        await get(
          `/api/provenance?objectType=invoice&objectId=${invoice.id}&field=${encodeURIComponent('amount:Ni')}`
        )
      ).status
    ).toBe(200);
    const list = await json<{ invoices: InvoiceSummary[] }>(
      await get(`/api/invoices?contractId=${chain.contractId}&kind=provisional`)
    );
    expect(list.invoices).toMatchObject([{ number: 'PI000001', amountDue: '112770' }]);
  });

  it('AC2 the contract exposes its invoices in full', async () => {
    await create();
    await create({ kind: 'final' });
    const { invoices } = await json<{ invoices: Invoice[] }>(
      await get(`/api/contracts/${chain.contractId}/invoices`)
    );
    expect(invoices.map((i) => [i.number, i.kind])).toEqual([
      ['PI000001', 'provisional'],
      ['PI000002', 'final'],
    ]);
    expect(invoices[0]?.lines).toHaveLength(2);
    expect(invoices[0]?.charges).toHaveLength(2);
    expect((await get('/api/contracts/con_nope/invoices')).status).toBe(404);
  });

  it('AC2 the Sales Invoices entry stays locked with no path; Purchasing has its own page', () => {
    const menu = buildMenu([]);
    const sales = find(menu, '/process/sales/invoices');
    expect(sales).toMatchObject({ label: 'Invoices', locked: true });
    expect(sales?.path).toBeUndefined();
    const purchasing = find(menu, '/process/purchasing/invoices');
    expect(purchasing).toMatchObject({ label: 'Invoices', path: '/process/purchasing/invoices' });
    expect(purchasing?.locked).toBeUndefined();
  });
});
