import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { listMetalPricingLines } from '../hedging/hedging.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { listSnapshots } from '../snapshots/snapshots.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import {
  ContractInputError,
  createContract,
  getContract,
  listContracts,
  listPricingConditions,
  listPricingLines,
  recordContractEvent,
  updateContract,
} from './contracts.server';
import { getContractOverview } from './overview.server';
import { eventMonth, finalLines, pricingLineFor, qpRuleText } from './contracts';

/**
 * Glencore P118317 / 54917731: 355 mt contained Ni, 20 % tolerance, provisional 90 %, ends 2019-04-30,
 * delivery December 2018 (2018-12-15), term delivery 2018-12 / shipment 2019-01.
 */
const nickelFinal = {
  metalReferenceId: NICKEL_REF,
  payablePct: '70',
  qpRule: 'month_average',
  qpOffset: 1,
};
const cobaltFinal = {
  metalReferenceId: COBALT_REF,
  payablePct: '46',
  qpRule: 'fixed_month',
  qpMonth: '2019-04',
};
const nickelProvisional = {
  kind: 'provisional',
  metalReferenceId: NICKEL_REF,
  payablePct: '70',
  qpRule: 'first_n_business_days',
  qpN: 10,
  qpOffset: 0,
};

function glencore(
  pricing: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
  item: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: '2018-11-18',
    endDate: '2019-04-30',
    currency: 'USD',
    deliveryDate: '2018-12-15',
    items: [
      {
        materialId: 'mat_m0001',
        quantity: '1643518.52',
        unit: 'kg',
        quality: [
          { element: 'H2O', percentage: '46', basis: 'NWW' },
          { element: 'Ni', percentage: '40', basis: 'NDW' },
          { element: 'Co', percentage: '4', basis: 'NDW' },
        ],
        pricing,
        ...item,
      },
    ],
    ...extra,
  };
}

describe('contract terms and provisional / final pricing lines', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const create = (input: Record<string, unknown>) => createContract(tenant, input, '2018-11-18');
  const hedgingCount = async (contractId: string) =>
    (
      await db.first<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM metal_hedging_lines h
           JOIN pricing_lines l ON l.id = h.pricing_line_id WHERE l.contract_id = $1`,
        [contractId]
      )
    )?.n;

  const fullTerms = {
    externalNumber: 'P118317',
    ourReference: '54917731',
    provisionalPct: '90',
    expectedDeliveryMonth: '2018-12',
    expectedShipmentMonth: '2019-01',
    paymentDaysProvisional: 5,
    paymentDaysFinal: '30',
    freightReimbursementCap: '12000',
    holdingTitleDate: '2018-12-20',
  };
  const fullItem = {
    quantity: '355',
    unit: 'mt',
    tolerancePct: '20',
    toleranceOption: 'seller',
    quantityBasis: 'contained_metal',
    quantityBasisElement: 'Ni',
  };

  it('AC1 the contract and its items store all the terms of the Glencore contract and read them back', async () => {
    const id = await create(glencore([nickelFinal, cobaltFinal], fullTerms, fullItem));
    const contract = await getContract(tenant, id);
    expect(contract).toMatchObject({
      externalNumber: 'P118317', // their reference (the seller's number)
      ourReference: '54917731', // our contract number (the buyer's reference)
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      expectedDeliveryMonth: '2018-12',
      expectedShipmentMonth: '2019-01',
      provisionalPct: '90',
      paymentDaysProvisional: 5,
      paymentDaysFinal: 30,
      freightReimbursementCap: '12000',
      holdingTitleDate: '2018-12-20',
    });
    expect(contract?.items[0]).toMatchObject({
      quantity: '355',
      unit: 'mt',
      tolerancePct: '20',
      toleranceOption: 'seller',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
    });
    // the list shows both numbers
    expect((await listContracts(tenant))[0]).toMatchObject({
      externalNumber: 'P118317',
      ourReference: '54917731',
    });
  });

  it('AC1 a saved contract can change its terms and clear them again', async () => {
    const id = await create(glencore([nickelFinal], fullTerms, fullItem));
    expect(
      await updateContract(
        tenant,
        id,
        glencore([nickelFinal], {}, { quantityBasis: 'wet_product' })
      )
    ).toBe(true);
    const contract = await getContract(tenant, id);
    expect(contract).toMatchObject({
      expectedDeliveryMonth: null,
      paymentDaysFinal: null,
      freightReimbursementCap: null,
      holdingTitleDate: null,
    });
    expect(contract?.items[0]).toMatchObject({
      quantityBasis: 'wet_product',
      quantityBasisElement: null,
      toleranceOption: null,
    });
  });

  it('AC1 the quantity basis is wet product, dry product or contained metal (with its element)', async () => {
    for (const quantityBasis of ['wet_product', 'dry_product']) {
      const id = await create(glencore([nickelFinal], {}, { quantityBasis }));
      expect((await getContract(tenant, id))?.items[0]).toMatchObject({
        quantityBasis,
        quantityBasisElement: null,
      });
    }
    const issuePaths = async (item: Record<string, unknown>) => {
      try {
        await create(glencore([nickelFinal], {}, item));
      } catch (error) {
        if (error instanceof ZodError) return error.issues.map((i) => i.path.join('.'));
      }
      return [];
    };
    expect(await issuePaths({ quantityBasis: 'tonnes' })).toContain('items.0.quantityBasis');
    expect(await issuePaths({ quantityBasis: 'contained_metal' })).toContain(
      'items.0.quantityBasisElement'
    );
    expect(
      await issuePaths({ quantityBasis: 'dry_product', quantityBasisElement: 'Ni' })
    ).toContain('items.0.quantityBasisElement');
    expect(await issuePaths({ toleranceOption: 'both' })).toContain('items.0.toleranceOption');
    expect(
      await issuePaths({ quantityBasis: 'contained_metal', quantityBasisElement: 'nickel' })
    ).toContain('items.0.quantityBasisElement');
  });

  it('AC1 months, days and dates are checked', async () => {
    const paths = async (extra: Record<string, unknown>) => {
      try {
        await create(glencore([nickelFinal], extra));
      } catch (error) {
        if (error instanceof ZodError) return error.issues.map((i) => i.path.join('.'));
      }
      return [];
    };
    expect(await paths({ expectedDeliveryMonth: '2018-13' })).toContain('expectedDeliveryMonth');
    expect(await paths({ expectedShipmentMonth: 'Jan 2019' })).toContain('expectedShipmentMonth');
    expect(await paths({ paymentDaysFinal: '-3' })).toContain('paymentDaysFinal');
    expect(await paths({ paymentDaysProvisional: 2.5 })).toContain('paymentDaysProvisional');
    expect(await paths({ freightReimbursementCap: '-1' })).toContain('freightReimbursementCap');
    expect(await paths({ holdingTitleDate: '20/12/2018' })).toContain('holdingTitleDate');
  });

  it('AC2 a contract written before the new fields reads them as null (never 0) and still opens', async () => {
    // As an existing row: only the columns that existed before migration 0022.
    await db.execute(
      `INSERT INTO contracts (id, organisation_id, direction, number, partner_id, start_date, end_date, currency, posting_date)
       VALUES ('con_old', 'org_hedgile', 'purchase', 'PC000900', 'bp_glencore', '2018-01-01', '2018-12-31', 'USD', '2018-01-01')`
    );
    await db.execute(
      `INSERT INTO contract_items (id, organisation_id, contract_id, line_no, material_id, quantity, unit)
       VALUES ('ci_old', 'org_hedgile', 'con_old', 1, 'mat_m0001', 100, 'mt')`
    );
    await db.execute(
      `INSERT INTO contract_pricing_conditions (id, organisation_id, item_id, metal_reference_id, metal, payable_pct, qp_rule, qp_offset, quantity, unit, sort_order)
       VALUES ('cpc_old', 'org_hedgile', 'ci_old', $1, 'Nickel', 70, 'month_average', 1, 100, 'mt', 0)`,
      [NICKEL_REF]
    );
    const contract = await getContract(tenant, 'con_old');
    expect(contract).toMatchObject({
      ourReference: null,
      expectedDeliveryMonth: null,
      expectedShipmentMonth: null,
      paymentDaysProvisional: null,
      paymentDaysFinal: null,
      freightReimbursementCap: null,
      holdingTitleDate: null,
    });
    expect(contract?.items[0]).toMatchObject({
      toleranceOption: null,
      quantityBasis: null,
      quantityBasisElement: null,
    });
    // the existing pricing condition is a final line
    expect(contract?.items[0]?.pricing[0]).toMatchObject({ kind: 'final', qpEvent: null });
    expect(await getContractOverview(tenant, 'con_old')).not.toBeNull();
  });

  it('AC2 a contract created without the new fields reads them as null and is valued as before', async () => {
    const withoutTerms = await create(glencore([nickelFinal, cobaltFinal]));
    const contract = await getContract(tenant, withoutTerms);
    expect(contract).toMatchObject({
      ourReference: null,
      expectedDeliveryMonth: null,
      paymentDaysProvisional: null,
      paymentDaysFinal: null,
      freightReimbursementCap: null,
      holdingTitleDate: null,
    });
    expect(contract?.items[0]).toMatchObject({ quantityBasis: null, toleranceOption: null });
    expect(await getContractOverview(tenant, withoutTerms)).not.toBeNull();
    // Terms change nothing in the value: the same contract with every term set has the same value.
    const withTerms = await create(glencore([nickelFinal, cobaltFinal], fullTerms, fullItem));
    const value = async (id: string) => (await listSnapshots(tenant, id)).at(-1)?.totalValue;
    expect(await value(withoutTerms)).toBeDefined();
    const plain = await create(
      glencore([nickelFinal, cobaltFinal], {}, { quantity: '355', unit: 'mt' })
    );
    const termed = withTerms;
    expect(await value(termed)).toBe(await value(plain));
  });

  it('AC4 every metal needs a final line: a provisional line alone is refused on its field', async () => {
    const error = await create(glencore([nickelProvisional, cobaltFinal])).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractInputError);
    expect(error).toMatchObject({ field: 'items.0.pricing.0.kind' });
    expect((error as Error).message).toMatch(/Nickel needs a final pricing line/);
  });

  it('AC4 a provisional line is optional, at most one per metal', async () => {
    const without = await create(glencore([nickelFinal, cobaltFinal]));
    expect((await listPricingConditions(tenant, without)).map((c) => c.kind)).toEqual([
      'final',
      'final',
    ]);
    const withOne = await create(glencore([nickelFinal, cobaltFinal, nickelProvisional]));
    expect((await listPricingConditions(tenant, withOne)).map((c) => c.kind).sort()).toEqual([
      'final',
      'final',
      'provisional',
    ]);
    const twice = await create(
      glencore([nickelFinal, nickelProvisional, { ...nickelProvisional, qpN: 5 }])
    ).catch((e: unknown) => e);
    expect(twice).toBeInstanceOf(ZodError); // the same reference twice as provisional
    // Another reference of the same metal: still one provisional line per metal.
    await db.execute(
      `INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, active)
       VALUES ('ref_ni_b', 'org_hedgile', 'Nickel', 'mtl_ni', 'Other Nickel', 'LME', 'upload', true)`
    );
    const twoRefs = await create(
      glencore([
        nickelFinal,
        nickelProvisional,
        { ...nickelProvisional, metalReferenceId: 'ref_ni_b' },
      ])
    ).catch((e: unknown) => e);
    expect(twoRefs).toBeInstanceOf(ContractInputError);
    expect(twoRefs).toMatchObject({ field: 'items.0.pricing.2.kind' });
  });

  it('AC4 pricingLineFor gives the provisional line when the metal has one, else its final line', () => {
    const line = (metal: string, kind: 'final' | 'provisional', qpRule: string) => ({
      metal,
      kind,
      qpRule,
    });
    const conditions = [
      line('Nickel', 'final', 'month_average'),
      line('Nickel', 'provisional', 'first_n_business_days'),
      line('Cobalt', 'final', 'fixed_month'),
    ];
    expect(pricingLineFor(conditions, 'Nickel', 'provisional')?.qpRule).toBe(
      'first_n_business_days'
    );
    expect(pricingLineFor(conditions, 'Cobalt', 'provisional')?.qpRule).toBe('fixed_month');
    expect(pricingLineFor(conditions, 'Nickel', 'final')?.qpRule).toBe('month_average');
    expect(pricingLineFor(conditions, 'Copper', 'provisional')).toBeUndefined();
    expect(finalLines(conditions)).toHaveLength(2);
  });

  it('AC5 a pricing line tied to an event has no month until the event date is recorded, and the save still works', async () => {
    const id = await create(
      glencore([
        {
          ...nickelFinal,
          qpEvent: 'holding_title_certificate',
        },
        cobaltFinal,
      ])
    );
    const [ni] = await listPricingConditions(tenant, id);
    expect(ni).toMatchObject({ qpEvent: 'holding_title_certificate', qpOffset: 1, qpMonth: null });
    expect(qpRuleText(ni as never)).toBe('Average of M+1 of the holding title certificate');
    // Nickel is built from the best estimate of the event date (the contract's delivery date) and marked
    // estimated; Cobalt (fixed month) is split as always.
    const before = await listMetalPricingLines(tenant, { contractId: id, kind: 'final' });
    expect(before.find((l) => l.metal === 'Nickel')?.hedgingLineCount).toBeGreaterThan(0);
    expect(before.find((l) => l.metal === 'Nickel')?.qpEstimated).toBe(true);
    expect(before.find((l) => l.metal === 'Cobalt')?.hedgingLineCount).toBeGreaterThan(0);
    expect(before.find((l) => l.metal === 'Cobalt')?.qpEstimated).toBe(false);
  });

  it('AC5 recording the event date sets the month (event month + offset) and the hedging lines appear', async () => {
    const id = await create(
      glencore([{ ...nickelFinal, qpEvent: 'holding_title_certificate' }, cobaltFinal])
    );
    expect(await recordContractEvent(tenant, id, 'holding_title_certificate', '2018-12-20')).toBe(
      true
    );
    const [ni] = await listPricingConditions(tenant, id);
    expect(ni?.qpMonth).toBe('2019-01');
    expect((await listPricingLines(tenant, id)).find((l) => l.metal === 'Nickel')).toMatchObject({
      qpMonth: '2019-01',
      qpEvent: 'holding_title_certificate',
    });
    const lines = await listMetalPricingLines(tenant, { contractId: id, kind: 'final' });
    const nickel = lines.find((l) => l.metal === 'Nickel');
    expect(nickel).toMatchObject({
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
    });
    expect(nickel?.hedgingLineCount).toBeGreaterThan(0);
    expect((await getContract(tenant, id))?.holdingTitleDate).toBe('2018-12-20');
    const audit = await db.first<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'contract.event_recorded' AND object_id = $1",
      [id]
    );
    expect(audit?.n).toBe(1);
  });

  it('AC5 a corrected event date moves the month and the hedging lines follow', async () => {
    const id = await create(
      glencore([{ ...nickelFinal, qpEvent: 'holding_title_certificate' }, cobaltFinal])
    );
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2018-12-20');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2018-11-20');
    const nickel = (await listMetalPricingLines(tenant, { contractId: id })).find(
      (l) => l.metal === 'Nickel'
    );
    expect(nickel).toMatchObject({
      qpMonth: '2018-12',
      qpStart: '2018-12-01',
      qpEnd: '2018-12-31',
    });
    expect(await getContractOverview(tenant, id)).not.toBeNull();
  });

  it('AC5 a delivery event follows the contract delivery date: setting it on a save fills the month', async () => {
    const input = (extra: Record<string, unknown>) =>
      glencore([{ ...nickelFinal, qpEvent: 'delivery' }, cobaltFinal], {
        deliveryDate: null,
        ...extra,
      });
    const id = await create(input({}));
    expect((await listPricingConditions(tenant, id))[0]?.qpMonth).toBeNull();
    // the delivery date is recorded on the contract
    expect(await updateContract(tenant, id, input({ deliveryDate: '2018-12-15' }))).toBe(true);
    expect((await listPricingConditions(tenant, id))[0]?.qpMonth).toBe('2019-01');
    const nickel = (await listMetalPricingLines(tenant, { contractId: id })).find(
      (l) => l.metal === 'Nickel'
    );
    expect(nickel?.hedgingLineCount).toBeGreaterThan(0);
    // or through the event call
    const other = await create(input({}));
    await recordContractEvent(tenant, other, 'delivery', '2018-12-13');
    expect((await listPricingConditions(tenant, other))[0]?.qpMonth).toBe('2019-01');
    expect((await getContract(tenant, other))?.deliveryDate).toBe('2018-12-13');
  });

  it('AC5 event months are only for rules that count from a month, and a bad date is refused', async () => {
    const spot = await create(
      glencore([{ ...nickelFinal, qpRule: 'spot', qpOffset: undefined, qpEvent: 'delivery' }])
    ).catch((e: unknown) => e);
    expect(spot).toBeInstanceOf(ZodError);
    expect(eventMonth('delivery', 1, { deliveryDate: null, holdingTitleDate: null })).toBeNull();
    expect(eventMonth('delivery', 1, { deliveryDate: '2018-12-15', holdingTitleDate: null })).toBe(
      '2019-01'
    );
    expect(
      eventMonth('holding_title_certificate', 2, {
        deliveryDate: null,
        holdingTitleDate: '2018-11-30',
      })
    ).toBe('2019-01');
    const id = await create(glencore([nickelFinal]));
    await expect(recordContractEvent(tenant, id, 'delivery', '15/12/2018')).rejects.toMatchObject({
      field: 'date',
    });
  });

  it('AC6 a provisional line is a pricing line without hedging lines', async () => {
    const plain = await create(glencore([nickelFinal, cobaltFinal]));
    const withProvisional = await create(glencore([nickelFinal, cobaltFinal, nickelProvisional]));
    // every metal has one provisional and one final pricing line, with or without a provisional condition
    expect(await listPricingLines(tenant, withProvisional)).toHaveLength(4);
    expect(await listPricingLines(tenant, plain)).toHaveLength(4);
    expect(
      (await listMetalPricingLines(tenant, { contractId: withProvisional, kind: 'final' })).map(
        (l) => l.metal
      )
    ).toEqual(['Nickel', 'Cobalt']);
    expect(await hedgingCount(withProvisional)).toBe(await hedgingCount(plain));
    expect(await hedgingCount(withProvisional)).toBeGreaterThan(0);
    // its final QP is the hedging QP (January 2019), not the provisional one (December 2018)
    const nickel = (
      await listMetalPricingLines(tenant, { contractId: withProvisional, kind: 'final' })
    ).find((l) => l.metal === 'Nickel');
    expect(nickel).toMatchObject({ qpMonth: '2019-01' });
  });

  it('AC6 the contract value uses the final lines only', async () => {
    const value = async (id: string) => (await listSnapshots(tenant, id)).at(-1)?.totalValue;
    const plain = await create(glencore([nickelFinal, cobaltFinal]));
    const withProvisional = await create(glencore([nickelFinal, cobaltFinal, nickelProvisional]));
    expect(await value(plain)).toBeDefined();
    expect(await value(withProvisional)).toBe(await value(plain));
  });
});
