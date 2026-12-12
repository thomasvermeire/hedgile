import { beforeEach, describe, expect, it } from 'vitest';
import type { ThreeWayMatch } from '../checks/three-way';
import type { Invoice } from '../invoices/invoices';
import { snapshotValue, type SnapshotInputs, type Waterfall } from '../snapshots/model';
import { loadQuoteTable } from '../hedging/test-support';
import { call } from '../test/context';
import type { TestDb } from '../test/db';
import type { ContractDetail } from './contracts';
import { createSampleContract, json, sampleContract, setupApp, type Setup } from './test-support';

/**
 * The sample contract (fixed costs 1 500, freight 250, S&H 80 and TC 35 per WMT) with one lot of NWW
 * 50 000 kg at 46 % H2O, Ni 40 % at 75 % payable invoiced at 12 000 per mt:
 *   metals 97 200; charges 50 WMT x 115 = 5 750; fixed 1 500; freight 250
 *   without other pricing conditions: total 97 200 - 5 750 - 1 500 + 250 = 90 200.00
 * Other pricing conditions: Insurance 2 500 deducted, Inspection rebate 300 added (net 2 200 deducted)
 *   total 90 200 - 2 500 + 300 = 88 000.00
 */
const others = [
  { description: 'Insurance', direction: 'deduct', amount: '2500', currency: 'USD' },
  { description: 'Inspection rebate', direction: 'add', amount: '300' },
];

describe('Other pricing conditions (lump sums) on a contract', () => {
  let s: Setup;
  const req = (method: string, path: string, body?: unknown) =>
    call(s.t.app, s.t.env, method, path, { cookie: s.cookie, ...(body ? { body } : {}) });
  const get = (path: string) => req('GET', path);
  async function createId(path: string, body: unknown): Promise<string> {
    const res = await req('POST', path, body);
    if (res.status !== 201) throw new Error(`${path}: ${await res.text()}`);
    return (await json<{ id: string }>(res)).id;
  }
  /** One call-off, delivery and lot on the contract; returns the delivery. */
  async function deliver(contractId: string): Promise<string> {
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    const callOffId = await createId('/api/call-offs', {
      contractId,
      itemId: detail.items[0]?.id,
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2019-02-01',
    });
    const deliveryId = await createId('/api/deliveries', {
      callOffId,
      deliveryDate: '2019-03-01',
    });
    await createId('/api/lots', {
      deliveryId,
      nww: '50000',
      h2oPct: '46',
      deliveryDate: '2019-03-05',
      storageLocationId: 'sloc_hedgile_hk_main',
      elements: [{ element: 'Ni', percentage: '40' }],
    });
    return deliveryId;
  }
  async function invoice(
    contractId: string,
    deliveryId: string,
    extra: Record<string, unknown> = {}
  ): Promise<Invoice> {
    const id = await createId('/api/invoices', {
      contractId,
      deliveryId,
      kind: 'provisional',
      invoiceDate: '2019-03-15',
      lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' }],
      ...extra,
    });
    return json<Invoice>(await get(`/api/invoices/${id}`));
  }

  beforeEach(async () => {
    s = await setupApp();
  });

  it('AC3 saving the contract stores the rows in order, as description, effect, amount and currency', async () => {
    const id = await createSampleContract(s, { otherConditions: others });
    const detail = await json<ContractDetail>(await get(`/api/contracts/${id}`));
    expect(detail.otherConditions).toEqual([
      {
        lineNo: 1,
        description: 'Insurance',
        direction: 'deduct',
        amount: '2500',
        currency: 'USD',
      },
      // the currency defaults to the contract's
      {
        lineNo: 2,
        description: 'Inspection rebate',
        direction: 'add',
        amount: '300',
        currency: 'USD',
      },
    ]);
    // a save replaces the rows, like charges
    const saved = await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({ otherConditions: [{ description: 'Insurance', amount: '1000' }] })
    );
    expect(saved.status).toBe(200);
    const after = await json<ContractDetail>(await get(`/api/contracts/${id}`));
    expect(after.otherConditions).toEqual([
      { lineNo: 1, description: 'Insurance', direction: 'deduct', amount: '1000', currency: 'USD' },
    ]);
  });

  it('AC2 a row has no basis: it is one amount for the whole contract, whatever the quantity', async () => {
    const id = await createSampleContract(s, {
      otherConditions: [{ description: 'Insurance', amount: '2500', unitBasis: 'wmt' }],
    });
    const columns = await s.t.db.query<{ name: string }>(
      `SELECT column_name AS name FROM information_schema.columns
        WHERE table_name = 'contract_other_conditions'`
    );
    expect(columns.map((c) => c.name)).not.toContain('unit_basis');
    expect(columns.map((c) => c.name)).not.toContain('element');
    const detail = await json<ContractDetail>(await get(`/api/contracts/${id}`));
    expect(Object.keys(detail.otherConditions?.[0] ?? {}).sort()).toEqual([
      'amount',
      'currency',
      'description',
      'direction',
      'lineNo',
    ]);
    // the same 2 500 on 50 000 kg and on twice that
    const small = await invoice(id, await deliver(id));
    const big = await invoice(id, await deliver(id), { nww: '100000', ndw: '54000' });
    expect(Number(small.total) - Number(big.total)).toBe(97200 - 2 * 97200 - (5750 - 2 * 5750));
    expect(small.otherConditionsTotal).toBe('2500');
    expect(big.otherConditionsTotal).toBe('2500');
  });

  it('AC4 a zero or negative amount, an empty description and another currency are refused on their row', async () => {
    const res = await req(
      'POST',
      '/api/contracts',
      sampleContract({
        otherConditions: [
          { description: 'Insurance', amount: '2500' },
          { description: 'Fee', amount: '0' },
          { description: 'Rebate', amount: '-5', direction: 'add' },
          { description: '  ', amount: '100' },
          { description: 'Survey', amount: 'ten' },
        ],
      })
    );
    expect(res.status).toBe(400);
    const { issues } = await json<{ issues: Record<string, string> }>(res);
    expect(issues).toMatchObject({
      'otherConditions.1.amount': 'Enter an amount above 0',
      'otherConditions.2.amount': 'Enter an amount above 0',
      'otherConditions.3.description': 'Describe the condition',
    });
    expect(issues['otherConditions.4.amount']).toBeDefined();
    expect(Object.keys(issues).some((k) => k.startsWith('otherConditions.0'))).toBe(false);
    // the currency is checked against the contract's: only that row is refused
    const currency = await req(
      'POST',
      '/api/contracts',
      sampleContract({
        otherConditions: [
          { description: 'Insurance', amount: '2500', currency: 'USD' },
          { description: 'Survey', amount: '100', currency: 'EUR' },
        ],
      })
    );
    expect(currency.status).toBe(400);
    expect((await json<{ issues: Record<string, string> }>(currency)).issues).toEqual({
      'otherConditions.1.currency':
        'Other pricing conditions are in the contract currency (USD) until exchange rates exist',
    });
    // nothing is saved
    const list = await json<{ contracts: unknown[] }>(await get('/api/contracts'));
    expect(list.contracts).toHaveLength(0);
  });

  it('AC5 each row has its own provenance and the save is audited with the rows', async () => {
    const id = await createSampleContract(s, { otherConditions: others });
    const prov = await json<{ latest: { value: string; trigger: string; formula: string } }>(
      await get(`/api/provenance?objectType=contract&objectId=${id}&field=other:1`)
    );
    expect(prov.latest).toMatchObject({
      value: '2500',
      trigger: 'pricing_conditions',
      formula: 'lump sum for the whole contract, deducted from the contract value',
    });
    const second = await json<{ latest: { value: string; formula: string } }>(
      await get(`/api/provenance?objectType=contract&objectId=${id}&field=other:2`)
    );
    expect(second.latest).toMatchObject({
      value: '300',
      formula: 'lump sum for the whole contract, added to the contract value',
    });
    await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({ otherConditions: [{ description: 'Insurance', amount: '1000' }] })
    );
    const audit = await s.t.db.query<{ action: string; details: { otherConditions: unknown } }>(
      `SELECT action, details FROM audit_log WHERE object_id = $1 ORDER BY seq`,
      [id]
    );
    expect(audit.map((a) => a.action)).toEqual(['contract.created', 'contract.updated']);
    expect(audit[0]?.details.otherConditions).toEqual([
      { lineNo: 1, description: 'Insurance', direction: 'deduct', amount: '2500', currency: 'USD' },
      {
        lineNo: 2,
        description: 'Inspection rebate',
        direction: 'add',
        amount: '300',
        currency: 'USD',
      },
    ]);
    expect(audit[1]?.details.otherConditions).toEqual([
      { lineNo: 1, description: 'Insurance', direction: 'deduct', amount: '1000', currency: 'USD' },
    ]);
    // the newest provenance of the row is the saved one
    const after = await json<{ latest: { value: string } }>(
      await get(`/api/provenance?objectType=contract&objectId=${id}&field=other:1`)
    );
    expect(after.latest.value).toBe('1000');
  });

  it('AC6 a deducted condition lowers and an added one raises the invoice total, provisional and final', async () => {
    const plain = await createSampleContract(s);
    const withOthers = await createSampleContract(s, { otherConditions: others });
    const before = await invoice(plain, await deliver(plain));
    expect(before).toMatchObject({ total: '90200', otherConditionsTotal: '0' });
    const delivery = await deliver(withOthers);
    const provisional = await invoice(withOthers, delivery);
    expect(provisional).toMatchObject({
      total: '88000',
      otherConditionsTotal: '2200',
      amountDue: '79200',
    });
    const final = await invoice(withOthers, delivery, {
      kind: 'final',
      settlesInvoiceId: provisional.id,
    });
    expect(final).toMatchObject({ total: '88000', provisionalPaid: '79200', amountDue: '8800' });
    const prov = await get(`/api/provenance?objectType=invoice&objectId=${final.id}&field=total`);
    const text = JSON.stringify(await prov.json());
    expect(text).toContain('other pricing conditions');
    expect(text).toContain('Insurance −2500, Inspection rebate +300');
    // the three-way match recalculates the total with them too: 2 200 below the same contract without
    await loadQuoteTable(s.t.db as TestDb);
    const expectedTotal = async (invoiceId: string) => {
      const m = await json<ThreeWayMatch>(await get(`/api/checks/invoices/${invoiceId}/three-way`));
      return Number(m.rows.find((r) => r.key === 'total')?.expected);
    };
    const plainExpected = await expectedTotal(before.id);
    expect(plainExpected).toBeGreaterThan(0);
    expect(plainExpected - (await expectedTotal(provisional.id))).toBe(2200);
    // only added: the total goes up
    const added = await createSampleContract(s, {
      otherConditions: [{ description: 'Bonus', direction: 'add', amount: '1000' }],
    });
    const up = await invoice(added, await deliver(added));
    expect(up).toMatchObject({ total: '91200', otherConditionsTotal: '-1000' });
  });

  it('AC6 the contract value counts them like fixed costs, and the waterfall puts them under pricing conditions', async () => {
    const id = await createSampleContract(s, { otherConditions: others });
    const plain = await createSampleContract(s);
    const delivery = await deliver(id);
    await deliver(plain);
    type Snaps = {
      snapshots: { id: string; event: string; totalValue: string; inputs: SnapshotInputs }[];
    };
    const snaps = await json<Snaps>(await get(`/api/snapshots/contracts/${id}`));
    const plainSnaps = await json<Snaps>(await get(`/api/snapshots/contracts/${plain}`));
    const contracting = snaps.snapshots.find((x) => x.event === 'contracting');
    const plainContracting = plainSnaps.snapshots.find((x) => x.event === 'contracting');
    expect(contracting?.inputs.otherConditions).toEqual([
      { description: 'Insurance', direction: 'deduct', amount: '2500' },
      { description: 'Inspection rebate', direction: 'add', amount: '300' },
    ]);
    // net 2 200 less than the same contract without them
    expect(Number(plainContracting?.totalValue) - Number(contracting?.totalValue)).toBe(2200);
    // the invoice event keeps what the invoice was calculated with
    await invoice(id, delivery);
    const after = await json<Snaps>(await get(`/api/snapshots/contracts/${id}`));
    const atInvoice = after.snapshots.find((x) => x.event === 'provisional_invoice');
    expect(atInvoice?.totalValue).toBe('88000.00');
    expect(atInvoice?.inputs.otherConditions).toEqual([
      { description: 'Other pricing conditions', direction: 'deduct', amount: '2200' },
    ]);
    // change only the conditions: the whole change is the Pricing conditions bar
    await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({ otherConditions: [{ description: 'Insurance', amount: '3000' }] })
    );
    await invoice(id, delivery, { kind: 'final' });
    const last = await json<Snaps>(await get(`/api/snapshots/contracts/${id}`));
    const provisionalSnap = last.snapshots.find((x) => x.event === 'provisional_invoice');
    const finalSnap = last.snapshots.find((x) => x.event === 'final_invoice');
    expect(finalSnap?.totalValue).toBe('87200.00');
    const { waterfall: w } = await json<{ waterfall: Waterfall }>(
      await get(
        `/api/snapshots/contracts/${id}/waterfall?start=${provisionalSnap?.id}&end=${finalSnap?.id}`
      )
    );
    const bar = (driver: string) => w.attribution.bars.find((b) => b.driver === driver);
    expect(bar('conditions')?.total).toBe('-800.00');
    expect(bar('quantity')?.total).toBe('0.00');
    expect(bar('market')?.total).toBe('0.00');
    expect(bar('conditions')?.inputs).toContainEqual({
      name: 'Other pricing conditions',
      from: '−2200',
      to: '−3000',
    });
  });

  it('AC7 a contract saved before this change shows no other pricing conditions and its value is unchanged', async () => {
    const id = await createSampleContract(s);
    const detail = await json<ContractDetail>(await get(`/api/contracts/${id}`));
    expect(detail.otherConditions).toEqual([]);
    // a snapshot stored before the field existed has no otherConditions and reads as none
    const snaps = await json<{ snapshots: { totalValue: string; inputs: SnapshotInputs }[] }>(
      await get(`/api/snapshots/contracts/${id}`)
    );
    const stored = snaps.snapshots[0];
    expect(stored?.inputs.otherConditions).toEqual([]);
    const { otherConditions: _none, ...older } = stored?.inputs ?? ({} as SnapshotInputs);
    expect(snapshotValue(older as SnapshotInputs).totalValue).toBe(stored?.totalValue);
    // an invoice stored before the column existed: 0, the total as it was
    const inv = await invoice(id, await deliver(id));
    expect(inv).toMatchObject({ total: '90200', otherConditionsTotal: '0' });
  });
});
