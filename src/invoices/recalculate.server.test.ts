/**
 * Story 6b1d7e73 "Recalculate the invoice from its own inputs and flag arithmetic differences", through the
 * real requests: the provisional invoice GLN-PI-2018-0412 is confirmed from its draft (story 6b1d7e71) and its
 * reconciliation (Purchasing > Invoices > invoice) carries the recalculation; every database call is counted.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { confirmProvisionalInvoiceDraft } from '../laimon/confirm-invoice.server';
import { fixtureResponse } from '../laimon/specimens';
import { setParameter } from '../parameters/parameters.server';
import { createAnalysis } from '../quality/analysis.server';
import { createApp } from '../server/app';
import type { Tenant } from '../tenancy/tenant';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import type { InvoiceReconciliation } from './reconcile';
import { getInvoiceReconciliation } from './reconcile.server';

describe('invoice recalculation on the invoice page (story 6b1d7e73)', () => {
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

  async function draft(id: string, changes: Record<string, string | null> = {}) {
    const fields = fixtureResponse('provisional_invoice');
    for (const [name, value] of Object.entries(changes)) {
      fields[name] = { value, confidence: 0.95, evidence: value };
    }
    await db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ($1, 'org_hedgile', 'u_hedge', 'provisional_invoice', 'draft', $2, 'GLN-PI-2018-0412.pdf', 'application/pdf', 1234, $3)`,
      [id, `drafts/${id}.pdf`, JSON.stringify(fields)]
    );
    return id;
  }

  const confirmBody = (contractId: string, extra: Record<string, unknown>) => ({
    contractId,
    externalNumber: 'GLN-PI-2018-0412',
    invoiceDate: '2018-12-20',
    dueDate: '2018-12-25',
    currency: 'USD',
    ...extra,
  });

  const reconciliation = async (invoiceId: string) => {
    counted.calls = 0;
    const res = await call(app(), env, 'GET', `/api/invoices/${invoiceId}/reconciliation`, {
      cookie,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    return { rec: (await res.json()) as InvoiceReconciliation, calls: counted.calls };
  };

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

  const confirmViaApi = async (draftId: string, contractId: string) => {
    const res = await call(app(), env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie,
      body: {
        ...confirmBody(contractId, { deliveryChoice: 'new', deliveryDate: '2018-12-15' }),
        postingDate: '2018-12-20',
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };

  it('AC3 GLN-PI-2018-0412 confirmed from its draft recalculates to its printed figures with no highlighted line, within the subrequest budget', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(await draft('drf_gln'), contractId);
    const { rec, calls } = await reconciliation(invoiceId);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    const r = rec.recalculation;
    expect(r).toMatchObject({
      applies: true,
      kind: 'provisional',
      currency: 'USD',
      tolerance: { amount: '0.01', quantityPct: '0.001' },
      highlighted: 0,
      penaltyStage: null,
    });
    expect(Object.fromEntries(r.rows.map((x) => [x.key, x.recalculated]))).toEqual({
      wmt: '1826.87200',
      dmt: '949.97344',
      'contained:Ni': '367.63972',
      'contained:Co': '52358.32336',
      'payable:Ni': '2062642.65',
      'payable:Co': '333203.49',
      'charge:SH': '-146149.76',
      'charge:TC': '-63940.52',
      'charge:DC': null,
      total: '2185755.86',
      provisional: '1967180.27',
    });
    // printed as stored (scale kept) next to it
    expect(r.rows.find((x) => x.key === 'contained:Co')).toMatchObject({
      printed: '52358.32336',
      unit: 'lb',
      status: 'match',
    });
  });

  it('AC5 an invoice with one wrong amount highlights exactly that line and the totals that depend on it', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(
      await draft('drf_wrong', {
        metalLines: [
          'Ni | $/MT | 8015.00000 | 70.00 | 2062742.65',
          'Co | $/lb | 13.83458 | 46.00 | 333203.49',
        ].join('\n'),
        totalValue: '2185855.86',
        provisionalAmountDue: '1967270.27',
      }),
      contractId
    );
    const r = (await reconciliation(invoiceId)).rec.recalculation;
    expect(r.rows.filter((x) => x.highlighted).map((x) => [x.key, x.status])).toEqual([
      ['payable:Ni', 'difference'],
      ['total', 'affected'],
      ['provisional', 'affected'],
    ]);
  });

  it('AC2 the tolerances are Settings parameters, read at the moment of use: a wider amount tolerance lets the 100.00 through', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(
      await draft('drf_wrong2', {
        metalLines: [
          'Ni | $/MT | 8015.00000 | 70.00 | 2062742.65',
          'Co | $/lb | 13.83458 | 46.00 | 333203.49',
        ].join('\n'),
        totalValue: '2185855.86',
        provisionalAmountDue: '1967270.27',
      }),
      contractId
    );
    await setParameter(tenant, 'invoice_recalc_amount_tolerance', '100');
    const r = (await reconciliation(invoiceId)).rec.recalculation;
    expect(r.tolerance.amount).toBe('100');
    expect(r.highlighted).toBe(0);
    expect(r.rows.find((x) => x.key === 'payable:Ni')?.difference).toBe('100');
  });

  it('AC1 an invoice computed by F9 from lots says it is not a printed invoice', async () => {
    const contractId = await glencoreContract();
    const res = await call(app(), env, 'POST', '/api/invoices', {
      cookie,
      body: {
        contractId,
        kind: 'provisional',
        invoiceDate: '2018-12-20',
        nww: '1826872',
        ndw: '949973.44',
        lines: [{ element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' }],
        postingDate: '2018-12-20',
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const r = (await reconciliation(id)).rec.recalculation;
    expect(r.applies).toBe(false);
    expect(r.reason).toMatch(/^Not a printed invoice/);
  });

  it('AC6 a contract with impurity penalties gets a separate penalty deduction line: the provisional amount of the penalty engine on the provisional invoice, the final amount on the final invoice', async () => {
    // As 0.20 % free, 3.00 per 0.10 % pro rata per dmt
    const contractId = await createContract(
      tenant,
      {
        direction: 'purchase',
        partnerId: 'bp_glencore',
        startDate: '2018-11-18',
        endDate: '2019-12-31',
        currency: 'USD',
        deliveryDate: '2018-12-15',
        penalties: [
          {
            elements: 'As',
            unit: 'pct',
            freeLimit: '0.20',
            step: '0.10',
            ratePerStep: '3.00',
            rateBasis: 'dmt',
            proRata: true,
          },
        ],
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '5000',
            unit: 'mt',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: '70',
                qpRule: 'fixed_month',
                qpMonth: '2019-01',
              },
            ],
          },
        ],
      },
      '2018-11-18'
    );
    const [item] = await listContractItems(tenant, contractId);
    const callOffId = await createCallOff(
      tenant,
      { contractId, itemId: item?.id, quantity: '5000', unit: 'mt', callOffDate: '2018-11-20' },
      '2018-11-20'
    );
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2018-12-15' },
      '2018-12-15'
    );
    // 6,250 WMT at 20 % = 5,000 dmt
    const lotId = await createLot(
      tenant,
      {
        deliveryId,
        nww: '6250000',
        h2oPct: '20',
        deliveryDate: '2018-12-15',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [{ element: 'Ni', percentage: '40' }],
      },
      '2018-12-15'
    );
    const assay = (stageId: string, as: string) => ({
      lotId,
      stageId,
      analysisDate: '2018-12-20',
      elements: [{ element: 'As', percentage: as, basis: 'NDW' }],
    });
    // PA 0.32 % -> 3.60 / dmt x 5,000 = 18,000.00; FA 0.25 % -> 1.50 / dmt = 7,500.00
    await createAnalysis(tenant, assay('qs_pa', '0.32'), '2018-12-20');
    await createAnalysis(tenant, assay('qs_fa', '0.25'), '2019-01-20');

    const confirmed = await confirmProvisionalInvoiceDraft(
      tenant,
      await draft('drf_pen'),
      confirmBody(contractId, { deliveryChoice: 'existing', deliveryId }),
      '2018-12-20'
    );
    const provisional = await getInvoiceReconciliation(tenant, confirmed.objectId);
    const penaltyRow = (rec: InvoiceReconciliation | null) =>
      rec?.recalculation.rows.find((r) => r.key === 'penalty');
    expect(provisional?.recalculation.penaltyStage).toBe('provisional');
    expect(penaltyRow(provisional)).toMatchObject({
      label: 'Impurity penalties (provisional)',
      printed: '0.00',
      recalculated: '-18000.00',
      status: 'difference',
      highlighted: true,
    });
    // the vendor's total does not deduct it: the recalculated total does, so the total is highlighted too
    expect(provisional?.recalculation.rows.find((r) => r.key === 'total')).toMatchObject({
      recalculated: '2167755.86',
      status: 'difference',
    });

    // the same invoice as a final invoice takes the engine's final amount
    await db.execute(`UPDATE invoices SET kind = 'final' WHERE id = $1`, [confirmed.objectId]);
    const final = await getInvoiceReconciliation(tenant, confirmed.objectId);
    expect(final?.recalculation.penaltyStage).toBe('final');
    expect(penaltyRow(final)).toMatchObject({
      label: 'Impurity penalties (final)',
      recalculated: '-7500.00',
    });
    expect(final?.recalculation.rows.some((r) => r.key === 'provisional')).toBe(false);
  });
});
