/**
 * Story 6b1d7e86 "Terms and price match: invoice vs contract and provisional QP", through the real requests:
 * the provisional invoice GLN-PI-2018-0412 is confirmed from its draft against PC000001 (P118317) and its
 * reconciliation (Purchasing > Invoices > invoice) carries the terms match; every database call is counted.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import type { InvoiceReconciliation } from '../invoices/reconcile';
import { getInvoiceReconciliation } from '../invoices/reconcile.server';
import { confirmProvisionalInvoiceDraft } from '../laimon/confirm-invoice.server';
import { fixtureResponse } from '../laimon/specimens';
import { setParameter } from '../parameters/parameters.server';
import { createAnalysis } from '../quality/analysis.server';
import { createApp } from '../server/app';
import type { Tenant } from '../tenancy/tenant';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import { qpAverage } from './terms-match.server';
import type { TermsRow } from './terms-match';

describe('terms and price match on the invoice page (story 6b1d7e86)', () => {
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

  /** PC000001 as the Glencore contract P118317 states it (provisional QP: first 10 business days of 2018-12). */
  async function glencoreContract(over: Record<string, unknown> = {}): Promise<string> {
    const res = await call(app(), env, 'POST', '/api/contracts', {
      cookie,
      body: sampleContract({
        ourReference: 'P118317',
        externalNumber: '54917731',
        contractType: 'spot',
        startDate: '2018-11-18',
        endDate: '2019-04-30',
        deliveryDate: '2018-12-15',
        paymentDaysProvisional: 5,
        incoterm: 'FOB',
        incotermPlace: 'Port of Loading in Prony Bay New Caledonia',
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '355',
            unit: 'mt',
            quantityBasis: 'contained_metal',
            quantityBasisElement: 'Ni',
            tolerancePct: '20',
            originCountry: 'NC',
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
        ...over,
      }),
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  const confirmViaApi = async (
    draftId: string,
    contractId: string,
    extra: Record<string, unknown> = {}
  ) => {
    const res = await call(app(), env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie,
      body: {
        ...confirmBody(contractId, { deliveryChoice: 'new', deliveryDate: '2018-12-15', ...extra }),
        postingDate: '2018-12-20',
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };

  const rowsOf = (rec: InvoiceReconciliation): Record<string, TermsRow> =>
    Object.fromEntries((rec.terms?.rows ?? []).map((r) => [r.key, r]));

  it('AC1 the reconciliation of a printed invoice compares payable %, unit price, charges, provisional %, currency, incoterm rule and place, origin, due date and pricing month, within the subrequest budget', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(await draft('drf_gln'), contractId);
    const { rec, calls } = await reconciliation(invoiceId);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(rec.terms).toMatchObject({ applies: true, kind: 'provisional', tolerancePct: 5 });
    expect(rec.terms?.rows.map((r) => r.key)).toEqual([
      'payable:Ni',
      'payable:Co',
      'price:Ni',
      'price:Co',
      'pricingMonth:Ni',
      'pricingMonth:Co',
      'charge:S&H',
      'chargeBasis:S&H',
      'charge:TC',
      'chargeBasis:TC',
      'charge:DC',
      'provisionalPct',
      'currency',
      'incoterm',
      'incotermPlace',
      'origin',
      'dueDate',
    ]);
  });

  it("AC2 unit prices are compared with Hedgile's provisional QP average (first 10 business days of 2018-12), in $/MT for Ni and $/lb for Co", async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(await draft('drf_gln'), contractId);
    const rows = rowsOf((await reconciliation(invoiceId)).rec);
    expect(rows['price:Ni']).toMatchObject({
      unit: '$/MT',
      contract: '8015',
      invoice: '8015.00000',
      deviation: '0.00000',
      status: 'match',
      source: 'Provisional QP 2018-12-03 to 2018-12-14, LME Nickel Cash Settlement',
    });
    // the workbook prices cobalt with 2.20462 lb/kg, Hedgile with 2.20462262: a tiny deviation within the tolerance
    expect(rows['price:Co']).toMatchObject({
      unit: '$/lb',
      contract: '13.83457',
      invoice: '13.83458',
      deviation: '0.00009',
      status: 'match',
    });
    expect(rows['price:Co']?.source).toMatch(/^Provisional QP 2018-12-03 to 2018-12-14, .*MBLL/);
    expect(qpAverage(['8', '9'])).toBe('8.500000000000');
    expect(qpAverage([])).toBeNull();
  });

  it('AC3 the Delivery costs line on the invoice, which the contract does not have, is flagged as on one side only', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(await draft('drf_gln'), contractId);
    const { rec } = await reconciliation(invoiceId);
    expect(rowsOf(rec)['charge:DC']).toMatchObject({
      label: 'Delivery costs',
      contract: null,
      status: 'one_side',
      highlighted: true,
    });
    // a contract charge the invoice does not print is flagged too
    const other = await glencoreContract({
      charges: [
        { code: 'S&H', description: 'Shipping and handling', amountPerWmt: '80' },
        { code: 'TC', description: 'Treatment charge', amountPerWmt: '35' },
        { code: 'INS', description: 'Insurance', amountPerWmt: '2' },
      ],
    });
    const second = await confirmViaApi(await draft('drf_gln2'), other);
    expect(rowsOf((await reconciliation(second)).rec)['charge:INS']).toMatchObject({
      contract: '2',
      invoice: null,
      status: 'one_side',
      highlighted: true,
    });
  });

  it('AC4 GLN-PI-2018-0412 vs PC000001 shows payable 70/46, charges 80/35 per WMT, 90 %, USD and due 2018-12-25 matching, and incoterm and origin as the contract states them', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(await draft('drf_gln'), contractId);
    const { rec } = await reconciliation(invoiceId);
    expect(rec.contractNumber).toBe('PC000001');
    const rows = rowsOf(rec);
    const shown = (key: string) => [rows[key]?.contract, rows[key]?.invoice, rows[key]?.status];
    expect(shown('payable:Ni')).toEqual(['70', '70.00', 'match']);
    expect(shown('payable:Co')).toEqual(['46', '46.00', 'match']);
    expect(shown('charge:S&H')).toEqual(['80 (deducted)', '80 (deducted)', 'match']);
    expect(shown('chargeBasis:S&H')).toEqual(['per WMT', 'per WMT', 'match']);
    expect(shown('charge:TC')).toEqual(['35 (deducted)', '35 (deducted)', 'match']);
    expect(shown('chargeBasis:TC')).toEqual(['per WMT', 'per WMT', 'match']);
    expect(shown('provisionalPct')).toEqual(['90', '90', 'match']);
    expect(shown('currency')).toEqual(['USD', 'USD', 'match']);
    expect(shown('dueDate')).toEqual(['2018-12-25', '2018-12-25', 'match']);
    expect(shown('pricingMonth:Ni')).toEqual(['2018-12', '2018-12', 'match']);
    expect(shown('incoterm')).toEqual(['FOB (Incoterms 2020)', 'FOB', 'match']);
    expect(shown('incotermPlace')).toEqual([
      'Port of Loading in Prony Bay New Caledonia',
      'Port of Prony Bay, New Caledonia',
      'match',
    ]);
    expect(shown('origin')).toEqual(['New Caledonia (NC)', 'New Caledonia (NC)', 'match']);
    // only the Delivery costs line (not on the contract) is highlighted
    expect(rec.terms?.highlighted).toBe(1);

    // the same invoice against a contract that states no incoterm, origin or payment days: "not stated"
    const bare = await glencoreContract({
      incoterm: null,
      incotermPlace: null,
      paymentDaysProvisional: null,
    });
    const second = await confirmViaApi(await draft('drf_bare'), bare);
    const bareRows = rowsOf((await reconciliation(second)).rec);
    for (const key of ['incoterm', 'incotermPlace', 'dueDate']) {
      expect(bareRows[key], key).toMatchObject({
        contract: null,
        status: 'not_stated',
        highlighted: false,
      });
    }
  });

  it('AC5 deviations beyond the Settings tolerance are highlighted, exact-match fields on any difference; the tolerance is read when the page is opened', async () => {
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(
      await draft('drf_dev', {
        metalLines: [
          'Ni | $/MT | 8100.00000 | 70.00 | 2084511.95',
          'Co | $/lb | 13.83458 | 46.00 | 333203.49',
        ].join('\n'),
        countryOfOrigin: 'Australia',
        incoterm: 'CIF Shanghai',
      }),
      contractId,
      { dueDate: '2018-12-24' }
    );
    let rows = rowsOf((await reconciliation(invoiceId)).rec);
    // 8,100 vs 8,015 is +1.06 %: within the default 5 %
    expect(rows['price:Ni']).toMatchObject({
      deviation: '1.06051',
      status: 'match',
      highlighted: false,
    });
    for (const key of ['incoterm', 'incotermPlace', 'origin', 'dueDate']) {
      expect(rows[key], key).toMatchObject({ status: 'deviation', highlighted: true });
    }
    await setParameter(tenant, 'three_way_match_tolerance_pct', '1');
    rows = rowsOf((await reconciliation(invoiceId)).rec);
    expect(rows['price:Ni']).toMatchObject({ status: 'deviation', highlighted: true });
  });

  it('AC6 a printed impurity penalty is compared with the penalty engine within the tolerance, and a penalty on one side only is flagged', async () => {
    // As 0.20 % free, 3.00 per 0.10 % pro rata per dmt; PA 0.32 % on 5,000 dmt = 18,000.00
    const penaltyContract = await createContract(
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
    const [item] = await listContractItems(tenant, penaltyContract);
    const callOffId = await createCallOff(
      tenant,
      {
        contractId: penaltyContract,
        itemId: item?.id,
        quantity: '5000',
        unit: 'mt',
        callOffDate: '2018-11-20',
      },
      '2018-11-20'
    );
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2018-12-15' },
      '2018-12-15'
    );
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
    await createAnalysis(
      tenant,
      {
        lotId,
        stageId: 'qs_pa',
        analysisDate: '2018-12-20',
        elements: [{ element: 'As', percentage: '0.32', basis: 'NDW' }],
      },
      '2018-12-20'
    );
    const chargeLines = (penalty: string) =>
      [
        'Shipping & Handling | $/WMT | 80.00000 | -146149.76 |',
        'Treatment Charge | $/WMT | 35.00000 | -63940.52 |',
        ...(penalty ? [`Impurity penalties |  |  | ${penalty} |`] : []),
      ].join('\n');
    const penaltyRow = async (id: string, penalty: string) => {
      const confirmed = await confirmProvisionalInvoiceDraft(
        tenant,
        await draft(id, { chargeLines: chargeLines(penalty) }),
        confirmBody(penaltyContract, { deliveryChoice: 'existing', deliveryId }),
        '2018-12-20'
      );
      const rec = await getInvoiceReconciliation(tenant, confirmed.objectId);
      return rec ? rowsOf(rec)['penalty'] : undefined;
    };
    expect(await penaltyRow('drf_p1', '-18000.00')).toMatchObject({
      contract: '-18000',
      invoice: '-18000.00',
      status: 'match',
      source: 'Penalty engine, provisional stage',
    });
    // 3 % off: within the default 5 %
    expect(await penaltyRow('drf_p2', '-18540.00')).toMatchObject({
      status: 'match',
      deviation: '-3.00000',
    });
    expect(await penaltyRow('drf_p3', '-20000.00')).toMatchObject({
      status: 'deviation',
      highlighted: true,
    });
    // the contract has a schedule and the engine a penalty, the invoice prints none
    expect(await penaltyRow('drf_p4', '')).toMatchObject({
      status: 'one_side',
      invoice: null,
      highlighted: true,
    });

    // a printed penalty on an invoice of a contract without a schedule
    const contractId = await glencoreContract();
    const invoiceId = await confirmViaApi(
      await draft('drf_p5', { chargeLines: chargeLines('-500.00') }),
      contractId
    );
    expect(rowsOf((await reconciliation(invoiceId)).rec)['penalty']).toMatchObject({
      contract: null,
      invoice: '-500.00',
      status: 'one_side',
      highlighted: true,
    });
  });
});
