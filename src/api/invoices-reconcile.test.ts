import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAnalysis,
  createSpecimen,
  get,
  post,
  seedDecember2018Prices,
  setupApp,
  type Setup,
  type Specimen,
} from '../checks/test-support';
import type { MatchRow } from '../checks/three-way';
import type { InvoiceListRow, InvoiceReconciliation } from '../invoices/reconcile';
import { call } from '../test/context';
import type { TestDb } from '../test/db';

const row = (rows: MatchRow[], key: string): MatchRow => {
  const found = rows.find((r) => r.key === key);
  if (!found) throw new Error(`no row ${key}`);
  return found;
};

describe('Purchasing > Invoices: list and reconciliation', () => {
  let s: Setup;
  let chain: Specimen;

  const invoice = (overrides: Record<string, unknown> = {}) =>
    post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      lines: [
        { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
        { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
      ],
      ...overrides,
    });
  const rec = (id: string) => get<InvoiceReconciliation>(s, `/api/invoices/${id}/reconciliation`);

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
    await seedDecember2018Prices(s.t.db as TestDb);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
  });

  it('AC2: lists purchase invoices with type, vendor, contract, delivery, date, total and match status', async () => {
    const id = await invoice();
    const { invoices } = await get<{ invoices: InvoiceListRow[] }>(s, '/api/invoices/purchasing');
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      id,
      number: 'PI000001',
      kind: 'provisional',
      vendor: 'Glencore International AG',
      contractNumber: 'PC000001',
      deliveryNumber: 'PC000001/01/1',
      invoiceDate: '2018-12-20',
      currency: 'USD',
      matchStatus: 'matched',
      matchText: 'matched',
    });
    expect(invoices[0]?.total).toMatch(/^\d+(\.\d+)?$/);
  });

  it('AC2: the status counts the deviations, and is n/a when a figure has nothing to be compared with', async () => {
    await invoice({ nww: '1826872', ndw: '1000000' }); // NDW and water off
    const { invoices } = await get<{ invoices: InvoiceListRow[] }>(s, '/api/invoices/purchasing');
    expect(invoices[0]?.matchStatus).toBe('deviations');
    expect(invoices[0]?.matchText).toMatch(/^\d+ deviations?$/);
    await (s.t.db as TestDb).exec(
      "DELETE FROM prices WHERE price_date >= '2018-12-01' AND price_date <= '2018-12-31'"
    );
    await invoice();
    const again = await get<{ invoices: InvoiceListRow[] }>(s, '/api/invoices/purchasing');
    expect(again.invoices.map((i) => i.matchStatus)).toEqual(['deviations', 'na']);
    expect(again.invoices[1]?.matchText).toBe('n/a');
  });

  it('AC2: an unknown invoice has no reconciliation (404)', async () => {
    const res = await call(s.t.app, s.t.env, 'GET', '/api/invoices/nope/reconciliation', {
      cookie: s.cookie,
    });
    expect(res.status).toBe(404);
  });

  it('AC3: invoiced NWW, H2O % and NDW are compared with the lots, with the deviation', async () => {
    const r = await rec(await invoice());
    expect(row(r.match.rows, 'nww')).toMatchObject({ delivery: '1826.872', status: 'ok' });
    expect(row(r.match.rows, 'ndw')).toMatchObject({ delivery: '949.97344', status: 'ok' });
    // water of the lots: (1,826,872 - 949,973.44) / 1,826,872 x 100 = 48 %
    expect(row(r.match.rows, 'h2o')).toMatchObject({
      unit: '%',
      delivery: '48',
      expected: '48',
      invoice: '48',
      deviationPct: '0.00000',
      status: 'ok',
    });
  });

  it('AC3: a wrong dry weight flags NDW and the water %, with the deviation in %', async () => {
    const r = await rec(await invoice({ nww: '1826872', ndw: '1000000' }));
    expect(row(r.match.rows, 'ndw')).toMatchObject({ deviationPct: '5.26610', status: 'flagged' });
    // (1,826,872 - 1,000,000) / 1,826,872 = 45.26163 % against 48 %
    const h2o = row(r.match.rows, 'h2o');
    expect(h2o.invoice).toBe('45.26163');
    expect(h2o.deviationPct).toMatch(/^-5\.7\d{4}$/);
    expect(h2o.status).toBe('flagged');
  });

  it('AC3: the water % is flagged only when strictly above the Settings tolerance', async () => {
    // 5 % below 48 % is exactly 45.6 %: NDW = 1,826,872 x (1 - 0.456) = 993,818.368 kg
    const at = await rec(await invoice({ nww: '1826872', ndw: '993818.368' }));
    expect(row(at.match.rows, 'h2o')).toMatchObject({ deviationPct: '-5.00000', status: 'ok' });
    const above = await rec(await invoice({ nww: '1826872', ndw: '993818.369' }));
    expect(row(above.match.rows, 'h2o').status).toBe('flagged');
  });

  it('AC3: the water % has nothing to be compared with when the invoice has no weight', async () => {
    const r = await rec(await invoice({ nww: '0', ndw: '0' }));
    expect(row(r.match.rows, 'h2o')).toMatchObject({ invoice: null, status: 'not_comparable' });
  });

  it('AC4: an assay that differs from the lots is flagged above the tolerance, not at it', async () => {
    // lot Ni 38.7 %: 5 % above is 40.635 %
    const at = await rec(
      await invoice({
        lines: [
          { element: 'Ni', assayPct: '40.635', payablePct: '70', metalPrice: '8015' },
          { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
        ],
      })
    );
    expect(row(at.match.rows, 'lotAssay:Ni')).toMatchObject({
      deviationPct: '5.00000',
      status: 'ok',
    });
    const above = await rec(
      await invoice({
        lines: [
          { element: 'Ni', assayPct: '40.636', payablePct: '70', metalPrice: '8015' },
          { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
        ],
      })
    );
    expect(row(above.match.rows, 'lotAssay:Ni').status).toBe('flagged');
  });

  it('AC4: a final invoice is compared with the FA analysis when there is one', async () => {
    await addAnalysis(s, chain.lotId, 'qs_fa', { h2o: '48', ni: '39', co: '2.5' });
    const pi = await invoice();
    const fi = await invoice({ kind: 'final', settlesInvoiceId: pi });
    const r = await rec(fi);
    expect(r.match.qualityStage).toBe('FA');
    expect(row(r.match.rows, 'assay:Ni')).toMatchObject({ analysis: '39', expected: '39' });
    expect(row(r.match.rows, 'lotAssay:Ni').expected).toBe('38.7');
  });

  it('AC5: a final invoice shows the provisional invoice it settles, what was paid and the balance', async () => {
    const pi = await invoice();
    const provisional = await rec(pi);
    expect(provisional.settlement).toBeNull();
    const fi = await rec(await invoice({ kind: 'final', settlesInvoiceId: pi }));
    const st = fi.settlement;
    expect(st?.basis).toBe('tied');
    expect(st?.settled.map((i) => i.id)).toEqual([pi]);
    expect(st?.amountPaid).toBe(Number(provisional.amountDue).toFixed(2));
    expect(st?.finalTotal).toBe(Number(fi.total).toFixed(2));
    expect(st?.expectedBalance).toBe((Number(fi.total) - Number(provisional.amountDue)).toFixed(2));
    expect(st?.vendorBalance).toBe(Number(fi.amountDue).toFixed(2));
    expect(st?.status).toBe('ok');
    expect(st?.deviationPct).toBe('0.00000');
  });

  it('AC5: untied, the final invoice settles every provisional invoice of its delivery', async () => {
    const a = await invoice({ invoicedPct: '40' });
    const b = await invoice({ invoicedPct: '50' });
    const fi = await rec(await invoice({ kind: 'final' }));
    expect(fi.settlement?.basis).toBe('delivery');
    expect(fi.settlement?.settled.map((i) => i.id)).toEqual([a, b]);
    const paid = (await rec(a)).amountDue;
    const paidB = (await rec(b)).amountDue;
    expect(fi.settlement?.amountPaid).toBe((Number(paid) + Number(paidB)).toFixed(2));
    expect(fi.settlement?.status).toBe('ok');
  });

  it('AC5: a final invoice with no provisional invoice settles nothing', async () => {
    const fi = await rec(await invoice({ kind: 'final' }));
    expect(fi.settlement).toMatchObject({ basis: 'none', settled: [], amountPaid: '0.00' });
    expect(fi.settlement?.expectedBalance).toBe(fi.settlement?.finalTotal);
  });

  it('AC5: a balance that differs from the vendor invoice is flagged', async () => {
    // the final invoice deducted nothing, a provisional invoice of the delivery turns up afterwards
    const fi = await invoice({ kind: 'final' });
    await invoice();
    const r = await rec(fi);
    expect(r.settlement?.basis).toBe('delivery');
    expect(r.settlement?.deductedOnInvoice).toBe('0.00');
    expect(r.settlement?.vendorBalance).toBe(r.settlement?.finalTotal);
    expect(r.settlement?.status).toBe('flagged');
    expect(Number(r.settlement?.deviationPct)).toBeGreaterThan(5);
  });
});

describe('Purchasing > Invoices: assays when the analysis and the lots disagree', () => {
  it('AC4: the invoiced assays are compared with the lots AND with the active analysis, separately', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s);
    await seedDecember2018Prices(s.t.db as TestDb);
    // PA says Ni 36 %, the lot says 38.7 %: the invoice (38.7 %) agrees with the lot only
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '36', co: '2.5' });
    const id = await post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      lines: [
        { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
        { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
      ],
    });
    const r = await get<InvoiceReconciliation>(s, `/api/invoices/${id}/reconciliation`);
    expect(r.match.qualityStage).toBe('PA');
    expect(row(r.match.rows, 'lotAssay:Ni')).toMatchObject({
      delivery: '38.7',
      expected: '38.7',
      invoice: '38.7',
      deviationPct: '0.00000',
      status: 'ok',
    });
    expect(row(r.match.rows, 'assay:Ni')).toMatchObject({
      analysis: '36',
      expected: '36',
      deviationPct: '7.50000',
      status: 'flagged',
    });
    expect(row(r.match.rows, 'assay:Ni').expectedSource).toBe('PA analysis');
    expect(row(r.match.rows, 'lotAssay:Co').status).toBe('ok');
  });
});
