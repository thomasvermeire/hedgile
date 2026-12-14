/**
 * Story 6b1d7e71 "Confirm invoice draft: store all read fields on the invoice and link it to a delivery":
 * the provisional invoice GLN-PI-2018-0412 (contract PC000001 / P118317 / 54917731) is confirmed through the
 * real confirm request; every database call is counted (`countingDb`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sampleContract } from '../contracts/test-support';
import { overviewFigures, type ContractOverview } from '../contracts/overview';
import type { Delivery } from '../deliveries/deliveries';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import type { Invoice } from '../invoices/invoices';
import { createApp } from '../server/app';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import { fixtureResponse } from './specimens';

describe('confirming a provisional invoice draft (story 6b1d7e71)', () => {
  let db: TestDb;
  let counted: ReturnType<typeof countingDb>;
  const env = createTestEnv();
  const app = () => createApp({ db: () => counted });
  let cookie: string;
  let contractId: string;

  const post = async (path: string, body: unknown) =>
    call(app(), env, 'POST', path, { cookie, body });
  const get = async <T>(path: string): Promise<T> => {
    const res = await call(app(), env, 'GET', path, { cookie });
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as T;
  };

  async function createContract(overrides: Record<string, unknown> = {}): Promise<string> {
    const res = await post(
      '/api/contracts',
      sampleContract({
        ourReference: 'P118317',
        externalNumber: '54917731',
        contractType: 'spot',
        startDate: '2018-11-18',
        endDate: '2019-04-30',
        deliveryDate: '2018-12-15',
        paymentDaysProvisional: 5,
        fixedCosts: '0',
        freightReimbursement: '0',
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
        ...overrides,
      })
    );
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function draft(id = 'drf_pi', changes: Record<string, string | null> = {}) {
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

  const body = (extra: Record<string, unknown> = {}) => ({
    contractId,
    deliveryChoice: 'new',
    deliveryDate: '2018-12-15',
    externalNumber: 'GLN-PI-2018-0412',
    invoiceDate: '2018-12-20',
    dueDate: '2018-12-25',
    currency: 'USD',
    postingDate: '2018-12-20',
    ...extra,
  });

  const confirm = async (draftId: string, b: unknown = body()) => {
    counted.calls = 0;
    const res = await post(`/api/laimon/drafts/${draftId}/confirm`, b);
    return { res, calls: counted.calls };
  };

  const confirmed = async (draftId: string, b: unknown = body()) => {
    const { res, calls } = await confirm(draftId, b);
    expect(res.status, await res.clone().text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    return { invoice: await get<Invoice>(`/api/invoices/${id}`), calls };
  };

  const count = async (table: string) =>
    (
      await db.first<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ${table} WHERE organisation_id = 'org_hedgile'`
      )
    )?.n ?? 0;

  beforeEach(async () => {
    db = await createTestDb();
    await hedgileWithQuoteTable(db);
    counted = countingDb(db);
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
    contractId = await createContract();
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 confirming GLN-PI-2018-0412 stores the header, 2 weight lines, 2 contained metals, 2 price lines, 3 charge lines and the totals on the invoice, linked to PC000001', async () => {
    const draftId = await draft();
    const { invoice, calls } = await confirmed(draftId);
    // one atomic batch plus the hedging sync of the declared delivery: within the subrequest budget
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(invoice).toMatchObject({
      contractId,
      contractNumber: 'PC000001',
      kind: 'provisional',
      externalNumber: 'GLN-PI-2018-0412',
      invoiceDate: '2018-12-20',
      currency: 'USD',
      dueDate: '2018-12-25',
      dueDateSource: 'printed',
      // the F9 columns hold the printed totals, not a recalculation
      nwwKg: '1826872',
      ndwKg: '949973.44',
      metalsTotal: '2395846.14',
      chargesTotal: '210090.28',
      total: '2185755.86',
      invoicedPct: '90',
      amountDue: '1967180.27',
      lines: [],
      charges: [],
    });
    expect(invoice.printed).toEqual({
      pricingMonth: '2018-12',
      seller: 'Glencore International AG',
      billTo: 'Hedgile Limited',
      attention: null,
      material: 'Intermediate Product of Nickel Metallurgy',
      countryOfOrigin: 'New Caledonia',
      incoterm: 'FOB Port of Prony Bay, New Caledonia',
      contractReference: 'P118317',
      contractReferenceLabel: 'SALES CONTRACT NO',
      paymentReference: 'GLN-PI-2018-0412 / P118317',
      // exactly as printed: trailing zeros kept, units and bases as printed
      totalWmt: '1826.87200',
      moisturePct: '48.00',
      dmt: '949.97344',
      weightLines: [
        { containerType: 'HH containers', unit: 'WMT', wetWeight: '0.00000' },
        { containerType: 'QNVU/RNOU containers', unit: 'WMT', wetWeight: '1826.87200' },
      ],
      containedMetals: [
        { element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' },
        { element: 'Co', gradePct: '2.50', quantity: '52358.32336', unit: 'lb' },
      ],
      priceLines: [
        {
          metal: 'Ni',
          priceUnit: '$/MT',
          unitPrice: '8015.00000',
          payablePct: '70.00',
          payableAmount: '2062642.65',
        },
        {
          metal: 'Co',
          priceUnit: '$/lb',
          unitPrice: '13.83458',
          payablePct: '46.00',
          payableAmount: '333203.49',
        },
      ],
      charges: [
        {
          code: 'SH',
          name: 'Shipping & Handling',
          unitBasis: '$/WMT',
          rate: '80.00000',
          amount: '-146149.76',
          onFinal: false,
        },
        {
          code: 'TC',
          name: 'Treatment Charge',
          unitBasis: '$/WMT',
          rate: '35.00000',
          amount: '-63940.52',
          onFinal: false,
        },
        {
          code: 'DC',
          name: 'Delivery costs',
          unitBasis: null,
          rate: null,
          amount: null,
          onFinal: true,
        },
      ],
    });
    // the PDF is attached to the invoice and the draft points at it
    expect(
      await db.first(
        `SELECT 1 FROM attachments WHERE object_type = 'invoice' AND object_id = $1 AND r2_key = $2`,
        [invoice.id, `drafts/${draftId}.pdf`]
      )
    ).not.toBeNull();
    expect(
      await db.first<{ status: string; objectId: string }>(
        `SELECT status, object_id AS "objectId" FROM extraction_drafts WHERE id = $1`,
        [draftId]
      )
    ).toEqual({ status: 'confirmed', objectId: invoice.id });
  });

  it('AC1 confirming twice makes one invoice, and a draft whose printed lines cannot be read saves nothing', async () => {
    const draftId = await draft();
    await confirmed(draftId);
    const again = await confirm(draftId);
    expect(again.res.status).toBe(200);
    expect(await count('invoices')).toBe(1);

    const broken = await draft('drf_broken', { totalValue: null });
    const { res } = await confirm(broken);
    expect(res.status).toBe(400);
    const { issues } = (await res.json()) as { issues: Record<string, string> };
    expect(issues.totalValue).toMatch(/no total value/);
    expect(await count('invoices')).toBe(1);
    expect(await count('deliveries')).toBe(1);
  });

  it('AC2 a delivery created on confirm takes its declared figures from the invoice with source provisional invoice, and no lot is created', async () => {
    const { invoice } = await confirmed(await draft());
    expect(invoice.deliveryId).not.toBeNull();
    const delivery = await get<Delivery>(`/api/deliveries/${invoice.deliveryId ?? ''}`);
    expect(delivery).toMatchObject({ contractId, callOffNumber: 'PC000001/01' });
    expect(delivery.declared).toMatchObject({
      quantity: '1826.872',
      unit: 'mt',
      source: 'provisional_invoice',
      h2oPct: '48',
      wmt: '1826.87200',
      dmt: '949.97344',
    });
    expect(delivery.declared.assays.map((a) => [a.element, a.percentage])).toEqual([
      ['Ni', '38.7'],
      ['Co', '2.5'],
    ]);
    expect(delivery.declared.assays.find((a) => a.element === 'Ni')?.quantity).toBe('367.63972');
    expect(await count('lots')).toBe(0);
  });

  it('AC2 the person picks an existing delivery of the contract, or chooses none; without a choice nothing is saved', async () => {
    const callOff = await db.first<{ id: string }>(
      'SELECT id FROM call_offs WHERE contract_id = $1',
      [contractId]
    );
    const made = await post('/api/deliveries', {
      callOffId: callOff?.id,
      deliveryDate: '2018-12-14',
    });
    const { id: deliveryId } = (await made.json()) as { id: string };

    // no choice: refused, the invoice is never left unlinked by itself
    const withoutChoice = { ...body(), deliveryChoice: undefined };
    const refused = await confirm(await draft('drf_a'), withoutChoice);
    expect(refused.res.status).toBe(400);
    expect(await count('invoices')).toBe(0);

    // another contract's delivery is refused
    const other = await confirm('drf_a', body({ deliveryChoice: 'existing', deliveryId: 'dlv_x' }));
    expect(other.res.status).toBe(400);

    const { invoice } = await confirmed('drf_a', body({ deliveryChoice: 'existing', deliveryId }));
    expect(invoice.deliveryId).toBe(deliveryId);
    expect(await count('deliveries')).toBe(1);
    // that delivery had no declared figures: it takes the invoice's
    const delivery = await get<Delivery>(`/api/deliveries/${deliveryId}`);
    expect(delivery.declared).toMatchObject({
      quantity: '1826.872',
      source: 'provisional_invoice',
    });

    const { invoice: unlinked } = await confirmed(
      await draft('drf_b'),
      body({ deliveryChoice: 'none' })
    );
    expect(unlinked.deliveryId).toBeNull();
    expect(await count('deliveries')).toBe(1);
  });

  it("AC3 when the delivery already has declared figures, the invoice's figures do not overwrite them", async () => {
    const callOff = await db.first<{ id: string }>(
      'SELECT id FROM call_offs WHERE contract_id = $1',
      [contractId]
    );
    const made = await post('/api/deliveries', {
      callOffId: callOff?.id,
      deliveryDate: '2018-12-14',
      declaredQuantity: '1800',
      declaredUnit: 'mt',
      declaredSource: 'bill_of_lading',
      declaredH2oPct: '46',
      declaredAssays: [{ element: 'Ni', percentage: '40' }],
    });
    const { id: deliveryId } = (await made.json()) as { id: string };
    const before = await get<Delivery>(`/api/deliveries/${deliveryId}`);
    const { invoice } = await confirmed(
      await draft(),
      body({ deliveryChoice: 'existing', deliveryId })
    );
    expect(invoice.deliveryId).toBe(deliveryId);
    // the invoice keeps its own printed figures ...
    expect(invoice.printed?.totalWmt).toBe('1826.87200');
    // ... and the delivery keeps what it was declared with
    const after = await get<Delivery>(`/api/deliveries/${deliveryId}`);
    expect(after.declared).toEqual(before.declared);
    expect(after.declared).toMatchObject({
      quantity: '1800',
      source: 'bill_of_lading',
      h2oPct: '46',
    });
    const audit = await db.first<{ details: { declared: string } }>(
      "SELECT details FROM audit_log WHERE action = 'laimon.confirmed' AND object_id = $1",
      [invoice.id]
    );
    expect(audit?.details.declared).toBe('kept');
  });

  it("AC4 the due date is stored as read; when it isn't printed it is the invoice date + paymentDaysProvisional", async () => {
    const { invoice: printed } = await confirmed(await draft('drf_printed'));
    expect(printed).toMatchObject({ dueDate: '2018-12-25', dueDateSource: 'printed' });

    // not printed: 2018-12-20 + 5 days
    const { invoice: derived } = await confirmed(
      await draft('drf_derived', { dueDate: null }),
      body({ dueDate: undefined, deliveryChoice: 'none' })
    );
    expect(derived).toMatchObject({ dueDate: '2018-12-25', dueDateSource: 'payment_days' });
    const why = await get<{ latest: { formula: string | null } }>(
      `/api/provenance?objectType=invoice&objectId=${derived.id}&field=dueDate`
    );
    expect(why.latest.formula).toMatch(/invoice date \+ payment days/);

    // a printed date is kept as read even when payment days would give another
    const { invoice: other } = await confirmed(
      await draft('drf_other', { dueDate: '2019-01-04' }),
      body({ dueDate: '2019-01-04', deliveryChoice: 'none' })
    );
    expect(other).toMatchObject({ dueDate: '2019-01-04', dueDateSource: 'printed' });

    // no print and no payment days: unknown (null), never guessed
    await db.execute('UPDATE contracts SET payment_days_provisional = NULL WHERE id = $1', [
      contractId,
    ]);
    const { invoice: unknown } = await confirmed(
      await draft('drf_unknown', { dueDate: null }),
      body({ dueDate: undefined, deliveryChoice: 'none' })
    );
    expect(unknown).toMatchObject({ dueDate: null, dueDateSource: null });
  });

  it('AC5 the contract overview (Invoices tab) carries the stored lines, each figure with its provenance', async () => {
    const { invoice } = await confirmed(await draft());
    const overview = await get<ContractOverview>(`/api/contracts/${contractId}/overview`);
    const shown = overview.invoices.find((i) => i.id === invoice.id);
    expect(shown?.printed?.weightLines).toHaveLength(2);
    expect(shown?.printed?.containedMetals).toHaveLength(2);
    expect(shown?.printed?.priceLines).toHaveLength(2);
    expect(shown?.printed?.charges).toHaveLength(3);
    const figures = overviewFigures(overview).filter((f) => f.objectId === invoice.id);
    expect(figures.map((f) => f.field)).toEqual(
      expect.arrayContaining(['amount:Ni', 'amount:Co', 'charge:SH', 'charge:TC', 'dueDate'])
    );
    for (const f of figures) {
      const res = await call(
        app(),
        env,
        'GET',
        `/api/provenance?objectType=${f.objectType}&objectId=${f.objectId}&field=${encodeURIComponent(f.field)}`,
        { cookie }
      );
      expect(res.status, f.field).toBe(200);
    }
  });

  // Story 6b1e8e06: shipment references on the delivery and the invoice-to-delivery proposal.
  const shipment = {
    blNumber: 'PRB-0412',
    blDate: '2018-12-12',
    vessel: 'MV Ocean Pearl',
    shipmentNumber: null,
    placeOfLoading: 'Port of Prony Bay',
  };
  const delivery = async (extra: Record<string, unknown> = {}) => {
    const callOff = await db.first<{ id: string }>(
      'SELECT id FROM call_offs WHERE contract_id = $1',
      [contractId]
    );
    const made = await post('/api/deliveries', {
      callOffId: callOff?.id,
      deliveryDate: '2018-12-14',
      ...extra,
    });
    expect(made.status, await made.clone().text()).toBe(201);
    return ((await made.json()) as { id: string }).id;
  };
  interface Links {
    result: {
      status: string;
      delivery: { id: string } | null;
      reasons: string[];
      shipment?: { candidates: { deliveryId: string; fields: { field: string }[] }[] };
    };
  }

  it('AC3 confirming an invoice draft proposes the delivery whose B/L number matches and names the field; the confirm audit records it', async () => {
    const other = await delivery({ blNumber: 'PRB-0398' });
    const matching = await delivery({ blNumber: 'prb-0412', vessel: 'MV Ocean Pearl' });
    const draftId = await draft('drf_ship', { blNumber: ' PRB-0412 ', vessel: null });
    const { result } = await get<Links>(`/api/laimon/drafts/${draftId}/links`);
    expect(result.status).toBe('proposed');
    expect(result.delivery?.id).toBe(matching);
    expect(result.shipment?.candidates).toEqual([
      expect.objectContaining({
        deliveryId: matching,
        fields: [expect.objectContaining({ field: 'blNumber' })],
      }),
    ]);
    expect(result.reasons.join(' ')).toMatch(
      /B\/L number PRB-0412 printed on the document is on delivery/
    );
    expect(other).not.toBe(matching);

    const { invoice, calls } = await confirmed(
      draftId,
      body({ deliveryChoice: 'existing', deliveryId: matching })
    );
    expect(invoice.deliveryId).toBe(matching);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    const audit = await db.first<{
      details: { link: { agreed: boolean; laimon: { shipment: { candidates: unknown[] } } } };
    }>("SELECT details FROM audit_log WHERE action = 'laimon.confirmed' AND object_id = $1", [
      invoice.id,
    ]);
    expect(audit?.details.link.agreed).toBe(true);
    expect(audit?.details.link.laimon.shipment.candidates).toHaveLength(1);
  });

  it('AC3 with no matching delivery, or several, nothing is proposed and the person chooses', async () => {
    await delivery({ vessel: 'MV Ocean Pearl' });
    await delivery({ vessel: 'mv ocean pearl' });
    const several = await draft('drf_several', { vessel: 'MV Ocean Pearl' });
    const asked = await get<Links>(`/api/laimon/drafts/${several}/links`);
    expect(asked.result.status).toBe('ask');
    expect(asked.result.delivery).toBeNull();
    expect(asked.result.shipment?.candidates).toHaveLength(2);
    const none = await draft('drf_none', { blNumber: 'PRB-9999' });
    const unmatched = await get<Links>(`/api/laimon/drafts/${none}/links`);
    expect(unmatched.result.status).toBe('ask');
    expect(unmatched.result.shipment?.candidates).toEqual([]);
  });

  it('AC3 a delivery created on confirm takes the shipment references the invoice prints, like its declared figures', async () => {
    const draftId = await draft('drf_new', shipment);
    const { invoice, calls } = await confirmed(draftId);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    const made = await get<Delivery>(`/api/deliveries/${invoice.deliveryId}`);
    expect(made.references).toEqual(shipment);
    expect(made.declared.source).toBe('provisional_invoice');
  });

  it("AC3 an existing delivery keeps its own references and takes only the invoice's for the ones it lacks", async () => {
    const existing = await delivery({ blNumber: 'PRB-0412', vessel: 'MV Sea Star' });
    const draftId = await draft('drf_fill', shipment);
    await confirmed(draftId, body({ deliveryChoice: 'existing', deliveryId: existing }));
    const after = await get<Delivery>(`/api/deliveries/${existing}`);
    expect(after.references).toEqual({
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: 'MV Sea Star',
      shipmentNumber: null,
      placeOfLoading: 'Port of Prony Bay',
    });
    const audit = await db.first<{ details: { changed: string[] } }>(
      "SELECT details FROM audit_log WHERE action = 'delivery.references_changed' AND object_id = $1",
      [existing]
    );
    expect(audit?.details.changed).toEqual(['blDate', 'placeOfLoading']);
  });

  it('AC3 a draft whose B/L date is not a date is refused naming blDate, and nothing is saved', async () => {
    const draftId = await draft('drf_baddate', { blDate: '12 Dec 2018' });
    const { res } = await confirm(draftId);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/blDate/);
    expect(await count('invoices')).toBe(0);
    expect(await count('deliveries')).toBe(0);
  });
});
