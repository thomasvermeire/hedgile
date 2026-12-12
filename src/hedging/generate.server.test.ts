import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems, updateContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { setTestMode } from '../posting/test-mode.server';
import { getProvenance } from '../provenance/provenance.server';
import { priceFromKg } from '../prices/price-units';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { WORKBOOK } from './fixtures/quote-table';
import {
  PricingInputError,
  PricingLineNotFoundError,
  generatePricingLines,
  getMetalPricingLine,
  hedgingLinesFor,
  listMetalPricingLines,
  refreshPrices,
} from './hedging.server';
import { containedMetalKg } from './input';
import { hedgingTotals, isActive } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

const P = WORKBOOK.purchase;
const S = WORKBOOK.sale;

/** The workbook's PO / SO as a contract: material M-0001, Ni on M+1 of the delivery, Co fixed on April 2019. */
function dealInput(
  deal: typeof P | typeof S,
  direction: 'purchase' | 'sales',
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return sampleContract({
    direction,
    partnerId: direction === 'purchase' ? 'bp_glencore' : 'bp_traxys_fe',
    startDate: WORKBOOK.contractDate,
    endDate: '2019-12-31',
    deliveryDate: WORKBOOK.deliveryDate,
    items: [
      {
        materialId: 'mat_m0001',
        quantity: deal.quantityKgProduct,
        unit: 'kg',
        pricing: [
          {
            metalReferenceId: NICKEL_REF,
            payablePct: String(Number(deal.payableNickelPct) * 100),
            qpRule: 'month_average',
            qpOffset: 1,
          },
          {
            metalReferenceId: COBALT_REF,
            payablePct: String(Number(deal.payableCobaltPct) * 100),
            qpRule: 'fixed_month',
            qpMonth: '2019-04',
          },
        ],
      },
    ],
    ...extra,
  });
}

describe('metal pricing lines and hedging lines from contract items', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const purchase = (extra: Record<string, unknown> = {}) =>
    createContract(tenant, dealInput(P, 'purchase', extra), WORKBOOK.contractDate);
  const hedgingRows = async () =>
    (await db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM metal_hedging_lines'))?.n;

  it('AC1 an item of 1,643,518.52 kg at H2O 46%, Ni 40%, Co 4% gives a Ni line of 355,000 kg and a Co line of 35,500 kg', async () => {
    // The workbook carries the quantity unrounded (1643518.5185185184); 1,643,518.52 is how it shows.
    const ni = { waterPct: '0.46', metalPct: '0.4' };
    expect(containedMetalKg({ quantityKgProduct: P.quantityKgProduct, ...ni })).toBe(
      '355000.00000'
    );
    expect(Number(containedMetalKg({ quantityKgProduct: '1643518.52', ...ni })).toFixed(2)).toBe(
      '355000.00'
    );

    const contractId = await purchase();
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(lines.map((l) => [l.metal, l.quantityKg])).toEqual([
      ['Nickel', '355000.00000'],
      ['Cobalt', '35500.00000'],
    ]);
    // Saving the contract already split the final QPs into hedging lines.
    expect(lines.map((l) => l.hedgingLineCount)).toEqual([22, 7]);
  });

  it('AC1 the sales order of the workbook: 142,000 kg Ni and 14,200 kg Co', async () => {
    const contractId = await createContract(tenant, dealInput(S, 'sales'), WORKBOOK.contractDate);
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(lines.map((l) => [l.metal, l.quantityKg, l.side])).toEqual([
      ['Nickel', '142000.00000', 'sell'],
      ['Cobalt', '14200.00000', 'sell'],
    ]);
    const hedging = await hedgingLinesFor(tenant, lines[0]?.id ?? '');
    expect(hedging).toHaveLength(WORKBOOK.finalNickel.quotes);
    expect(hedgingTotals(hedging).quantityKg).toBe('142000.00000');
  });

  it('AC2 each line shows metal, buy/sell, physical/paper, kg metal, market, reference, AVG/Spot, QP month, start, end, currency and price', async () => {
    const contractId = await purchase();
    const [ni, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(ni).toMatchObject({
      metal: 'Nickel',
      side: 'buy',
      lineKind: 'physical',
      quantityKg: '355000.00000',
      market: 'LME',
      referenceName: 'LME Nickel Cash Settlement',
      qpType: 'avg',
      qpRule: 'month_average',
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      currency: 'USD',
      priceStatus: 'KNOWN',
      payablePct: '70',
      backtrading: false,
    });
    expect(priceFromKg(ni?.price ?? '', 'mt')).toBe('11454.55');
    expect(co).toMatchObject({
      metal: 'Cobalt',
      market: 'MB',
      qpType: 'avg',
      qpMonth: '2019-04',
      qpStart: '2019-04-01',
      qpEnd: '2019-04-30',
      currency: 'USD',
    });
    expect(Number(co?.price)).toBeCloseTo(33.3214285714, 8);
  });

  it('AC2 a spot pricing condition is one hedging line on the delivery date; with no quote that day the last known price stands in', async () => {
    const contractId = await createContract(
      tenant,
      sampleContract({
        startDate: WORKBOOK.contractDate,
        endDate: '2019-12-31',
        deliveryDate: '2019-01-05', // a Saturday
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1000',
            unit: 'mt',
            pricing: [{ metalReferenceId: NICKEL_REF, payablePct: '70', qpRule: 'spot' }],
          },
        ],
      }),
      WORKBOOK.contractDate
    );
    const [line] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(line).toMatchObject({
      qpType: 'spot',
      qpStart: '2019-01-05',
      qpEnd: '2019-01-05',
      priceStatus: 'LAST_KNOWN',
      hedgingLineCount: 1,
    });
    expect(priceFromKg(line?.price ?? '', 'mt')).toBe('10920.00');
  });

  it('AC3 lines are kept per lot when the item has lots', async () => {
    const contractId = await purchase();
    const [item] = await listContractItems(tenant, contractId);
    const callOffId = await createCallOff(
      tenant,
      {
        contractId,
        itemId: item?.id,
        quantity: '600000',
        unit: 'kg',
        callOffDate: '2018-12-01',
      },
      WORKBOOK.contractDate
    );
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: WORKBOOK.deliveryDate },
      WORKBOOK.contractDate
    );
    const lotId = await createLot(
      tenant,
      {
        deliveryId,
        nww: '300000',
        h2oPct: '46',
        deliveryDate: WORKBOOK.deliveryDate,
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [
          { element: 'Ni', percentage: '40' },
          { element: 'Co', percentage: '4' },
        ],
      },
      WORKBOOK.contractDate
    );
    const [ni, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const nickel = await hedgingLinesFor(tenant, ni?.id ?? '');
    // The first 22 lines were reversed and replaced by 22 lines of the lot (64,800 kg Ni)
    // and 22 lines of the rest of the contract quantity (290,200 kg).
    const active = nickel.filter(isActive);
    expect(active).toHaveLength(44);
    expect(active.filter((l) => l.lotId === lotId)).toHaveLength(22);
    expect(hedgingTotals(active.filter((l) => l.lotId === lotId)).quantityKg).toBe('64800.00000');
    expect(hedgingTotals(active.filter((l) => l.lotId === null)).quantityKg).toBe('290200.00000');
    expect(hedgingTotals(nickel).quantityKg).toBe('355000.00000');
    const cobalt = (await hedgingLinesFor(tenant, co?.id ?? '')).filter(isActive);
    expect(cobalt.filter((l) => l.lotId === lotId)).toHaveLength(7);
    expect(hedgingTotals(cobalt).quantityKg).toBe('35500.00000');
  });

  it('AC1 saving a contract again changes nothing; a new quantity reverses the lines and adds new ones', async () => {
    const input = dealInput(P, 'purchase');
    const contractId = await createContract(tenant, input, WORKBOOK.contractDate);
    expect(await hedgingRows()).toBe(29);
    await updateContract(tenant, contractId, input);
    expect(await hedgingRows()).toBe(29);

    const [item] = input.items as Record<string, unknown>[];
    await updateContract(
      tenant,
      contractId,
      dealInput(P, 'purchase', { items: [{ ...item, quantity: '2000000' }] })
    );
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(ni?.quantityKg).toBe('432000.00000');
    const lines = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(lines).toHaveLength(66); // 22 original, 22 reversals, 22 new
    expect(hedgingTotals(lines).quantityKg).toBe('432000.00000');
    expect(ni?.hedgingLineCount).toBe(22);
  });

  it('AC1 only the final QP creates lines: a provisional QP is priced for the provisional invoice and writes nothing', async () => {
    const contractId = await purchase();
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const before = await hedgingRows();
    const result = await generatePricingLines(
      tenant,
      lines.map((l) => ({
        pricingLineId: l.id,
        quantityKgMetal: l.quantityKg ?? '1',
        eventDate: WORKBOOK.deliveryDate,
        qpKind: 'provisional' as const,
      }))
    );
    expect(result.pricingLines).toEqual([]);
    expect(result.provisional.map((p) => [p.metal, p.qpStart, p.qpEnd])).toEqual([
      ['Nickel', '2018-12-03', '2018-12-14'],
      ['Cobalt', '2018-12-03', '2018-12-14'],
    ]);
    expect(priceFromKg(result.provisional[0]?.price ?? '', 'mt')).toBe('8015.00');
    expect(await hedgingRows()).toBe(before);
  });

  it('AC2 every figure has provenance and the write is audited', async () => {
    const contractId = await purchase();
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const id = ni?.id ?? '';
    const quantity = await getProvenance(tenant, 'pricing_line', id, 'quantityKg');
    expect(quantity?.latest.formula).toBe('quantity × (1 − H2O%) × metal%');
    const price = await getProvenance(tenant, 'pricing_line', id, 'price');
    expect(price?.latest.formula).toBe('average of the prices of its hedging lines');
    const first = (await hedgingLinesFor(tenant, id))[0];
    const hedgePrice = await getProvenance(tenant, 'metal_hedging_line', first?.id ?? '', 'price');
    expect(hedgePrice?.latest.trigger).toBe('market');
    const audit = await db.query('SELECT 1 FROM audit_log WHERE action = $1', [
      'pricing_line.hedged',
    ]);
    expect(audit).toHaveLength(2);
  });

  it('AC1 a contract is still saved when a pricing line cannot be split (no quote days)', async () => {
    await db.execute('DELETE FROM publication_calendars WHERE metal_reference_id = $1', [
      NICKEL_REF,
    ]);
    const contractId = await purchase();
    const [ni, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect([ni?.hedgingLineCount, co?.hedgingLineCount]).toEqual([0, 7]);
    expect(ni?.qpStart).toBeNull();
  });

  it('AC2 input is validated where it enters: quantity, unknown pricing line, dates, lots, future posting date', async () => {
    const contractId = await purchase();
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const base = {
      pricingLineId: ni?.id ?? '',
      quantityKgMetal: '355000',
      eventDate: WORKBOOK.deliveryDate,
    };
    await expect(
      generatePricingLines(tenant, [{ ...base, quantityKgMetal: '0' }])
    ).rejects.toThrow();
    await expect(
      generatePricingLines(tenant, [{ ...base, quantityKgMetal: '1e3' }])
    ).rejects.toThrow();
    await expect(
      generatePricingLines(tenant, [{ ...base, eventDate: '2018-02-30' }])
    ).rejects.toThrow();
    await expect(
      generatePricingLines(tenant, [{ ...base, pricingLineId: 'nope' }])
    ).rejects.toThrow(PricingLineNotFoundError);
    await expect(
      generatePricingLines(tenant, [
        { ...base, lots: [{ lotId: 'lot_x', quantityKgMetal: '400000' }] },
      ])
    ).rejects.toThrow(PricingInputError);
    await expect(
      generatePricingLines(tenant, [{ ...base, postingDate: '2999-01-01' }], {
        today: '2026-12-08',
      })
    ).rejects.toThrow(/test mode/);
    await setTestMode(tenant, true);
    const result = await generatePricingLines(tenant, [{ ...base, postingDate: '2999-01-01' }], {
      today: '2026-12-08',
    });
    // Nothing changed for this line, so nothing was written.
    expect(result.pricingLines[0]?.id).toBe(ni?.id);
    expect(result.pricingLines[0]?.postingDate).toBe(WORKBOOK.contractDate);
  });

  it('AC1 a later price turns LAST KNOWN lines into KNOWN lines and leaves KNOWN lines alone', async () => {
    await db.execute(
      "DELETE FROM prices WHERE price_date = '2019-01-17' AND metal_reference_id = $1",
      [NICKEL_REF]
    );
    const contractId = await purchase();
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const id = ni?.id ?? '';
    expect(ni?.priceStatus).toBe('LAST_KNOWN');
    expect(await refreshPrices(tenant, id)).toBe(0);

    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ('prc_late', 'org_hedgile', $1, '2019-01-17', 11.45, 'manual', '2019-01-17')`,
      [NICKEL_REF]
    );
    expect(await refreshPrices(tenant, id)).toBe(1);
    expect(await refreshPrices(tenant, id)).toBe(0);
    const after = await getMetalPricingLine(tenant, id);
    expect(after?.priceStatus).toBe('KNOWN');
    expect(priceFromKg(after?.price ?? '', 'mt')).toBe('11454.55');
    const status = await db.first<{ status: string }>(
      'SELECT status FROM pricing_lines WHERE id = $1',
      [id]
    );
    expect(status?.status).toBe('priced');
    const gap = (await hedgingLinesFor(tenant, id)).find((l) => l.quoteDay === '2019-01-17');
    expect(gap).toMatchObject({ status: 'KNOWN', priceDate: '2019-01-17' });
  });
});
