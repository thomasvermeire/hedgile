/**
 * Improvement 6b1d7e9b "Two-step match": through the real requests. GLN-PI-2018-0412 is confirmed from its
 * draft on PC000001-like terms (355 mt contained Ni, ±20 % at the seller's option), which declares the new
 * delivery from the invoice; the invoice page (`GET /api/invoices/:id/reconciliation`) carries `twoStep`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sampleContract } from '../contracts/test-support';
import { createLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import type { InvoiceReconciliation } from '../invoices/reconcile';
import { fixtureResponse } from '../laimon/specimens';
import { createAnalysis } from '../quality/analysis.server';
import { createApp } from '../server/app';
import type { Tenant } from '../tenancy/tenant';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import type { TwoStepMatch } from './two-step';

describe('two-step match on the invoice page (improvement 6b1d7e9b)', () => {
  let db: TestDb;
  let tenant: Tenant;
  let counted: ReturnType<typeof countingDb>;
  const env = createTestEnv();
  const app = () => createApp({ db: () => counted });
  let cookie: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    counted = countingDb(db);
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
  });
  afterEach(async () => {
    await db.close();
  });

  async function draft(id: string) {
    const fields = fixtureResponse('provisional_invoice');
    await db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ($1, 'org_hedgile', 'u_hedge', 'provisional_invoice', 'draft', $2, 'GLN-PI-2018-0412.pdf', 'application/pdf', 1234, $3)`,
      [id, `drafts/${id}.pdf`, JSON.stringify(fields)]
    );
    return id;
  }

  async function glencoreContract(): Promise<string> {
    const res = await call(app(), env, 'POST', '/api/contracts', {
      cookie,
      body: sampleContract({
        ourReference: 'P118317',
        externalNumber: '54917731',
        contractType: 'spot',
        startDate: '2018-11-18',
        endDate: '2019-04-30',
        deliveryDate: '2018-12-15',
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '355',
            unit: 'mt',
            quantityBasis: 'contained_metal',
            quantityBasisElement: 'Ni',
            tolerancePct: '20',
            toleranceOption: 'seller',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: '70',
                qpRule: 'first_n_business_days',
                qpN: 10,
                qpOffset: 1,
              },
              {
                metalReferenceId: COBALT_REF,
                payablePct: '46',
                qpRule: 'first_n_business_days',
                qpN: 4,
                qpOffset: 1,
              },
            ],
          },
        ],
      }),
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  const confirm = async (
    draftId: string,
    contractId: string,
    externalNumber: string,
    delivery: Record<string, unknown>
  ) => {
    const res = await call(app(), env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie,
      body: {
        contractId,
        externalNumber,
        invoiceDate: '2018-12-20',
        dueDate: '2018-12-25',
        currency: 'USD',
        postingDate: '2018-12-20',
        ...delivery,
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };

  const reconciliation = async (invoiceId: string) => {
    counted.calls = 0;
    const res = await call(app(), env, 'GET', `/api/invoices/${invoiceId}/reconciliation`, {
      cookie,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const rec = (await res.json()) as InvoiceReconciliation;
    expect(rec.twoStep).toBeTruthy();
    return { rec, twoStep: rec.twoStep as TwoStepMatch, calls: counted.calls };
  };

  const invoiceDelivery = async (invoiceId: string): Promise<string> => {
    const row = await db.first<{ deliveryId: string }>(
      `SELECT delivery_id AS "deliveryId" FROM invoices WHERE id = $1`,
      [invoiceId]
    );
    return row?.deliveryId ?? '';
  };

  it('AC4 GLN-PI-2018-0412 gives 367.63972 mt Ni, within 284–426 mt (+3.56% vs 355), within the subrequest budget', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirm(await draft('drf_gln'), contractId, 'GLN-PI-2018-0412', {
      deliveryChoice: 'new',
      deliveryDate: '2018-12-15',
    });
    const { twoStep, calls } = await reconciliation(invoiceId);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(twoStep.band).toMatchObject({
      basisLabel: 'Ni',
      unit: 'mt',
      contracted: '355',
      tolerancePct: '20',
      optionHolder: 'seller',
      min: '284',
      max: '426',
      invoiced: '367.63972',
      within: true,
      text: '367.63972 mt Ni, within 284–426 mt (+3.56% vs 355)',
    });
    expect(twoStep.band?.deviationPct).toBe('3.56048');
  });

  it('AC1 a provisional invoice is matched against the delivery declared figures and says so', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirm(await draft('drf_gln'), contractId, 'GLN-PI-2018-0412', {
      deliveryChoice: 'new',
      deliveryDate: '2018-12-15',
    });
    const { twoStep } = await reconciliation(invoiceId);
    expect(twoStep.source).toBe('declared');
    expect(twoStep.sourceText).toMatch(/^Declared figures of delivery .+ \(Provisional invoice\)$/);
    const delivery = twoStep.steps.find((s) => s.key === 'delivery');
    expect(delivery).toMatchObject({ label: 'Delivery (declared)', missing: null });
    // WMT 1,826.87200 / H2O 48.00 % / DMT 949.97344 compared against the declared figures
    expect(delivery?.values).toMatchObject({
      wmt: '1826.87200',
      h2o: '48.00000',
      dmt: '949.97344',
      'el:Ni': '367.63972',
    });
    const last = twoStep.pairs.find((p) => p.from === 'delivery' && p.to === 'invoice');
    expect(last?.rows.map((r) => [r.key, r.difference, r.status])).toEqual([
      ['wmt', '0.00000', 'ok'],
      ['h2o', '0.00000', 'ok'],
      ['dmt', '0.00000', 'ok'],
      ['el:Ni', '0.00000', 'ok'],
      ['el:Co', '0.00000', 'ok'],
    ]);
  });

  it('AC1 a final invoice is matched against the delivery lots and the final analysis and says so', async () => {
    const contractId = await glencoreContract();
    const provisionalId = await confirm(await draft('drf_gln'), contractId, 'GLN-PI-2018-0412', {
      deliveryChoice: 'new',
      deliveryDate: '2018-12-15',
    });
    const deliveryId = await invoiceDelivery(provisionalId);
    const lotId = await createLot(
      tenant,
      {
        deliveryId,
        nww: '1830000',
        h2oPct: '48',
        deliveryDate: '2018-12-15',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [{ element: 'Ni', percentage: '38.5' }],
      },
      '2018-12-20'
    );
    await createAnalysis(
      tenant,
      {
        lotId,
        stageId: 'qs_fa',
        analysisDate: '2019-01-20',
        elements: [{ element: 'Ni', percentage: '38.6', basis: 'NDW' }],
      },
      '2019-01-20'
    );
    const res = await call(app(), env, 'POST', '/api/invoices', {
      cookie,
      body: {
        contractId,
        deliveryId,
        kind: 'final',
        invoiceDate: '2019-02-10',
        lines: [{ element: 'Ni', assayPct: '38.6', payablePct: '70', metalPrice: '8015' }],
        postingDate: '2019-02-10',
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const finalId = ((await res.json()) as { id: string }).id;
    const { twoStep } = await reconciliation(finalId);
    expect(twoStep.source).toBe('lots');
    expect(twoStep.sourceText).toMatch(/1 lot\) with the final analysis \(FA\) of 1 of 1/);
    const delivery = twoStep.steps.find((s) => s.key === 'delivery');
    // NDW 1,830 x 0.52 = 951.6 mt; Ni from the FA: 951.6 x 38.6 % = 367.3176 mt (not the lot's 38.5 %)
    expect(delivery?.values).toMatchObject({
      wmt: '1830.00000',
      dmt: '951.60000',
      h2o: '48.00000',
      'el:Ni': '367.31760',
    });
    expect(delivery?.alreadyInvoiced).toBeNull();
    const last = twoStep.pairs.find((p) => p.from === 'delivery');
    expect(last?.rows.find((r) => r.key === 'el:Ni')).toMatchObject({
      from: '367.31760',
      to: '367.31760',
      status: 'ok',
    });
  });

  it('AC5 a second provisional invoice on the same delivery has the first subtracted and is flagged as double invoicing', async () => {
    const contractId = await glencoreContract();
    const first = await confirm(await draft('drf_1'), contractId, 'GLN-PI-2018-0412', {
      deliveryChoice: 'new',
      deliveryDate: '2018-12-15',
    });
    const deliveryId = await invoiceDelivery(first);
    const second = await confirm(await draft('drf_2'), contractId, 'GLN-PI-2018-0499', {
      deliveryChoice: 'existing',
      deliveryId,
    });
    const { twoStep } = await reconciliation(second);
    const delivery = twoStep.steps.find((s) => s.key === 'delivery');
    expect(delivery?.alreadyInvoiced?.['el:Ni']).toBe('367.63972');
    expect(delivery?.net?.['el:Ni']).toBe('0.00000');
    expect(delivery?.note).toMatch(
      /Less 1 other provisional invoice of this delivery: GLN-PI-2018-0412/
    );
    expect(twoStep.doubleInvoicing).toMatchObject({
      checked: true,
      flagged: true,
      invoicedTotal: '735.27944',
      declared: '367.63972',
    });
    expect(twoStep.doubleInvoicing.others).toEqual([
      expect.objectContaining({
        externalNumber: 'GLN-PI-2018-0412',
        duplicateOf: 'the same WMT, DMT and quantity',
      }),
    ]);
    expect(twoStep.doubleInvoicing.reasons).toHaveLength(2);
    expect(twoStep.flagged).toBeGreaterThan(0);
  });

  it('AC6 an invoice without a delivery says so in every step that needs one instead of showing zeros', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirm(await draft('drf_none'), contractId, 'GLN-PI-2018-0412', {
      deliveryChoice: 'none',
    });
    const { twoStep } = await reconciliation(invoiceId);
    const step = (k: string) => twoStep.steps.find((s) => s.key === k);
    expect(step('delivery')?.missing).toBe('No delivery is linked to this invoice.');
    expect(step('callOff')?.missing).toMatch(/^No delivery is linked/);
    expect(Object.values(step('delivery')?.values ?? {}).every((v) => v === null)).toBe(true);
    expect(twoStep.pairs.filter((p) => p.missing !== null).map((p) => p.label)).toEqual([
      'Contract → Call-off',
      'Call-off → Delivery (declared)',
      'Delivery (declared) → Provisional invoice',
    ]);
    expect(twoStep.doubleInvoicing.checked).toBe(false);
    // the band needs no delivery
    expect(twoStep.band?.within).toBe(true);
  });
});
