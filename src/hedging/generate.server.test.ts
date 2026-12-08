import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getProvenance } from '../provenance/provenance.server';
import { priceFromKg } from '../prices/price-units';
import { createTestDb, type TestDb } from '../test/db';
import { seedOrgWithUser } from '../test/context';
import type { Tenant } from '../tenancy/tenant';
import { setTestMode } from '../posting/test-mode.server';
import { WORKBOOK } from './fixtures/quote-table';
import {
  NoQuoteDaysError,
  PricingInputError,
  UnknownReferenceError,
  generatePricingLines,
  getPricingLine,
  hedgingLinesFor,
  listPricingLines,
  refreshPrices,
  replacePricingLine,
} from './hedging.server';
import { containedMetalKg, pricingInputsFromItem, type PricingItem } from './input';
import { hedgingTotals } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable, tenantFor } from './test-support';

const P = WORKBOOK.purchase;
const S = WORKBOOK.sale;

function item(
  deal: typeof P | typeof S,
  direction: 'purchase' | 'sale',
  extra: Partial<PricingItem> = {}
): PricingItem {
  return {
    contractId: deal.contract,
    itemId: `${deal.contract}-10`,
    direction,
    waterPct: deal.waterPct,
    quantityKgProduct: deal.quantityKgProduct,
    postingDate: WORKBOOK.contractDate,
    metals: [
      {
        metal: 'Nickel',
        referenceId: NICKEL_REF,
        metalPct: deal.nickelPct,
        payablePct: deal.payableNickelPct,
        finalQp: { rule: 'm_plus_1', params: { eventDate: WORKBOOK.deliveryDate } },
        provisionalQp: {
          rule: 'first_ten_business_days',
          params: { eventDate: WORKBOOK.deliveryDate },
        },
      },
      {
        metal: 'Cobalt',
        referenceId: COBALT_REF,
        metalPct: deal.cobaltPct,
        payablePct: deal.payableCobaltPct,
        finalQp: { rule: 'fixed_month', params: { month: '2019-04' } },
        provisionalQp: {
          rule: 'first_ten_business_days',
          params: { eventDate: WORKBOOK.deliveryDate },
        },
      },
    ],
    ...extra,
  };
}

describe('generate Metal Pricing Lines from contract items', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 an item of 1,643,518.52 kg at H2O 46%, Ni 40%, Co 4% gives a Ni line of 355,000 kg and a Co line of 35,500 kg', async () => {
    // The workbook carries the quantity unrounded (1643518.5185185184); 1,643,518.52 is how it shows.
    expect(
      containedMetalKg({
        quantityKgProduct: P.quantityKgProduct,
        waterPct: '0.46',
        metalPct: '0.4',
      })
    ).toBe('355000.00000');
    expect(
      containedMetalKg({
        quantityKgProduct: P.quantityKgProduct,
        waterPct: '0.46',
        metalPct: '0.04',
      })
    ).toBe('35500.00000');
    expect(
      Number(
        containedMetalKg({ quantityKgProduct: '1643518.52', waterPct: '0.46', metalPct: '0.4' })
      ).toFixed(2)
    ).toBe('355000.00');

    const { pricingLines, provisional } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(item(P, 'purchase'))
    );
    expect(pricingLines.map((l) => [l.metal, l.quantityKg])).toEqual([
      ['Nickel', '355000.00000'],
      ['Cobalt', '35500.00000'],
    ]);
    // Final QPs alone create lines (and so the exposure); the provisional QPs are only priced.
    expect(pricingLines.map((l) => l.hedgingLineCount)).toEqual([22, 7]);
    expect(provisional.map((p) => [p.metal, p.qpStart, p.qpEnd])).toEqual([
      ['Nickel', '2018-12-03', '2018-12-14'],
      ['Cobalt', '2018-12-03', '2018-12-14'],
    ]);
    expect(await listPricingLines(tenant)).toHaveLength(2);
  });

  it('AC1 the same item on the sales order: 142,000 kg Ni and 14,200 kg Co', async () => {
    const { pricingLines } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(item(S, 'sale'))
    );
    expect(pricingLines.map((l) => [l.metal, l.quantityKg, l.direction])).toEqual([
      ['Nickel', '142000.00000', 'sale'],
      ['Cobalt', '14200.00000', 'sale'],
    ]);
    const lines = await hedgingLinesFor(tenant, pricingLines[0]?.id ?? '');
    expect(lines).toHaveLength(WORKBOOK.finalNickel.quotes);
    expect(hedgingTotals(lines).quantityKg).toBe('142000.00000');
  });

  it('AC2 each line shows metal, buy/sell, physical/paper, kg metal, market, reference, AVG/Spot, QP month, start, end, currency and price', async () => {
    const { pricingLines } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(item(P, 'purchase'))
    );
    const [ni, co] = pricingLines;
    expect(ni).toMatchObject({
      metal: 'Nickel',
      direction: 'purchase',
      lineKind: 'physical',
      quantityKg: '355000.00000',
      market: 'LME',
      referenceName: 'LME Nickel Cash Settlement',
      qpType: 'avg',
      qpRule: 'm_plus_1',
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      currency: 'USD',
      priceStatus: 'KNOWN',
      payablePct: '0.7',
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

  it('AC2 a spot QP is one hedging line on the spot day; with no quote that day the last known price stands in', async () => {
    const input = {
      contractId: 'C-spot',
      itemId: 'C-spot-10',
      direction: 'sale' as const,
      lineKind: 'paper' as const,
      metal: 'Nickel',
      referenceId: NICKEL_REF,
      quantityKgMetal: '1000',
      qpRule: 'spot' as const,
      qpParams: { spotDate: '2019-01-05' }, // a Saturday
      postingDate: '2018-11-18',
    };
    const { pricingLines } = await generatePricingLines(tenant, [input]);
    expect(pricingLines[0]).toMatchObject({
      qpType: 'spot',
      lineKind: 'paper',
      qpStart: '2019-01-05',
      qpEnd: '2019-01-05',
      priceStatus: 'LAST_KNOWN',
      hedgingLineCount: 1,
    });
    expect(priceFromKg(pricingLines[0]?.price ?? '', 'mt')).toBe('10920.00');
  });

  it('AC3 lines are kept per lot when the item has lots', async () => {
    const { pricingLines } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(
        item(S, 'sale', {
          quantityKgProduct: undefined,
          lots: [
            { lotId: 'lot_1', quantityKgProduct: '300000' },
            { lotId: 'lot_2', quantityKgProduct: '357407.4074074074' },
          ],
        })
      )
    );
    expect(pricingLines.map((l) => [l.lotId, l.metal, l.quantityKg])).toEqual([
      ['lot_1', 'Nickel', '64800.00000'],
      ['lot_1', 'Cobalt', '6480.00000'],
      ['lot_2', 'Nickel', '77200.00000'],
      ['lot_2', 'Cobalt', '7720.00000'],
    ]);
    expect(await listPricingLines(tenant, { lotId: 'lot_2' })).toHaveLength(2);
    const lot1Nickel = pricingLines[0];
    expect(await hedgingLinesFor(tenant, lot1Nickel?.id ?? '')).toHaveLength(22);
  });

  it('AC1 only the final QP creates lines: a provisional input alone writes nothing', async () => {
    const provisionalOnly = pricingInputsFromItem(item(P, 'purchase')).filter(
      (i) => i.qpKind === 'provisional'
    );
    expect(provisionalOnly).toHaveLength(2);
    const result = await generatePricingLines(tenant, provisionalOnly);
    expect(result.pricingLines).toEqual([]);
    expect(priceFromKg(result.provisional[0]?.price ?? '', 'mt')).toBe('8015.00');
    expect(await listPricingLines(tenant)).toEqual([]);
    const row = await db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM metal_hedging_lines');
    expect(row?.n).toBe(0);
  });

  it('AC2 every figure has provenance and the write is audited', async () => {
    const { pricingLines } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final')
    );
    const line = pricingLines[0];
    const quantity = await getProvenance(tenant, 'metal_pricing_line', line?.id ?? '', 'quantity');
    expect(quantity?.latest.formula).toBe('NWW × (1 − H2O%) × metal%');
    const price = await getProvenance(tenant, 'metal_pricing_line', line?.id ?? '', 'price');
    expect(price?.latest.formula).toBe('average of the prices of its hedging lines');
    const first = (await hedgingLinesFor(tenant, line?.id ?? ''))[0];
    const hedgePrice = await getProvenance(tenant, 'metal_hedging_line', first?.id ?? '', 'price');
    expect(hedgePrice?.latest.trigger).toBe('market');
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE action = 'pricing_line.generated'"
    );
    expect(audit).toHaveLength(2);
  });

  it('AC2 input is validated where it enters: bad quantity, wrong metal, unknown reference, no quote days, future date', async () => {
    const base = pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final')[0];
    if (!base) throw new Error('no input');
    await expect(
      generatePricingLines(tenant, [{ ...base, quantityKgMetal: '0' }])
    ).rejects.toThrow();
    await expect(
      generatePricingLines(tenant, [{ ...base, quantityKgMetal: '1e3' }])
    ).rejects.toThrow();
    await expect(generatePricingLines(tenant, [{ ...base, metal: 'Cobalt' }])).rejects.toThrow(
      PricingInputError
    );
    await expect(generatePricingLines(tenant, [{ ...base, referenceId: 'nope' }])).rejects.toThrow(
      UnknownReferenceError
    );
    await db.execute('DELETE FROM publication_calendars WHERE metal_reference_id = $1', [
      NICKEL_REF,
    ]);
    await expect(generatePricingLines(tenant, [base])).rejects.toThrow(NoQuoteDaysError);
    await expect(
      generatePricingLines(tenant, [{ ...base, postingDate: '2999-01-01' }], {
        today: '2026-12-08',
      })
    ).rejects.toThrow(/test mode/);
    expect(await listPricingLines(tenant)).toEqual([]);
  });

  it('AC2 a future posting date is accepted in test mode', async () => {
    await setTestMode(tenant, true);
    const base = pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final')[0];
    if (!base) throw new Error('no input');
    const { pricingLines } = await generatePricingLines(tenant, [
      { ...base, postingDate: '2999-01-01' },
    ]);
    expect(pricingLines[0]?.postingDate).toBe('2999-01-01');
    expect(pricingLines[0]?.backtrading).toBe(true);
  });

  it('AC1 all inputs are written together or not at all', async () => {
    const [ni, co] = pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final');
    if (!ni || !co) throw new Error('no input');
    await expect(
      generatePricingLines(tenant, [ni, { ...co, referenceId: 'nope' }])
    ).rejects.toThrow(UnknownReferenceError);
    expect(await listPricingLines(tenant)).toEqual([]);
  });

  it('AC1 a later price turns LAST KNOWN lines into KNOWN lines and leaves KNOWN lines alone', async () => {
    await db.execute(
      "DELETE FROM prices WHERE price_date = '2019-01-17' AND metal_reference_id = $1",
      [NICKEL_REF]
    );
    const ni = pricingInputsFromItem(item(P, 'purchase')).filter(
      (i) => i.qpKind === 'final' && i.metal === 'Nickel'
    );
    const { pricingLines } = await generatePricingLines(tenant, ni);
    const id = pricingLines[0]?.id ?? '';
    expect(pricingLines[0]?.priceStatus).toBe('LAST_KNOWN');
    expect(await refreshPrices(tenant, id)).toBe(0);

    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ('prc_late', 'org_hedgile', $1, '2019-01-17', 11.45, 'manual', '2019-01-17')`,
      [NICKEL_REF]
    );
    expect(await refreshPrices(tenant, id)).toBe(1);
    expect(await refreshPrices(tenant, id)).toBe(0);
    const after = await getPricingLine(tenant, id);
    expect(after?.priceStatus).toBe('KNOWN');
    expect(priceFromKg(after?.price ?? '', 'mt')).toBe('11454.55');
    const gap = (await hedgingLinesFor(tenant, id)).find((l) => l.quoteDay === '2019-01-17');
    expect(gap).toMatchObject({ status: 'KNOWN', priceDate: '2019-01-17' });
  });

  it('AC1 a later event replaces a pricing line through reversal lines: quantities net to the new figures', async () => {
    const [ni] = pricingInputsFromItem(item(S, 'sale')).filter(
      (i) => i.qpKind === 'final' && i.metal === 'Nickel'
    );
    if (!ni) throw new Error('no input');
    const { pricingLines } = await generatePricingLines(tenant, [ni]);
    const original = pricingLines[0];
    // SO sheet, Provisional Invoice: 142,000 kg becomes 147,055.89 kg of Ni.
    const replacement = await replacePricingLine(tenant, original?.id ?? '', {
      ...ni,
      quantityKgMetal: '147055.89',
    });
    expect(replacement.quantityKg).toBe('147055.89000');
    const rows = await listPricingLines(tenant);
    expect(rows.map((r) => [r.quantityKg, r.isReversal, r.reversed])).toEqual([
      ['142000.00000', false, true],
      ['-142000.00000', true, false],
      ['147055.89000', false, false],
    ]);
    const oldLines = await hedgingLinesFor(tenant, original?.id ?? '');
    expect(oldLines).toHaveLength(44);
    expect(hedgingTotals(oldLines).quantityKg).toBe('0.00000');
    expect(hedgingTotals(await hedgingLinesFor(tenant, replacement.id)).quantityKg).toBe(
      '147055.89000'
    );
    // A reversed line cannot be replaced twice.
    await expect(replacePricingLine(tenant, original?.id ?? '', ni)).rejects.toThrow(
      PricingInputError
    );
  });

  it("AC1 another organisation sees and changes none of Hedgile's pricing and hedging lines", async () => {
    const { pricingLines } = await generatePricingLines(
      tenant,
      pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final')
    );
    await seedOrgWithUser(db, {
      orgId: 'org_other',
      orgName: 'Other',
      userId: 'u_other',
      email: 'o@x.test',
    });
    const other = tenantFor(db, 'org_other', 'u_other');
    const id = pricingLines[0]?.id ?? '';
    expect(await listPricingLines(other)).toEqual([]);
    expect(await getPricingLine(other, id)).toBeNull();
    expect(await hedgingLinesFor(other, id)).toEqual([]);
    await expect(refreshPrices(other, id)).rejects.toThrow();
    await expect(
      replacePricingLine(other, id, {
        ...(pricingInputsFromItem(item(P, 'purchase'))[0] ?? ({} as never)),
      })
    ).rejects.toThrow();
    await expect(
      generatePricingLines(
        other,
        pricingInputsFromItem(item(P, 'purchase')).filter((i) => i.qpKind === 'final')
      )
    ).rejects.toThrow(UnknownReferenceError);
    expect(await listPricingLines(tenant)).toHaveLength(2);
  });
});
