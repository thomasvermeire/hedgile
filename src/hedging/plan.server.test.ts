import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { priceFromKg } from '../prices/price-units';
import { amount, toDecimalString } from '../units/decimal';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { WORKBOOK } from './fixtures/quote-table';
import { planHedgingLines, pricingLinePrice } from './plan';
import { resolveQp } from './qp';
import { priceQuoteDays, quoteDaysOf } from './quotes.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

describe('known and last-known prices on hedging lines', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  async function plan(referenceId: string, rule: 'm_plus_1' | 'fixed_month', kg: string) {
    const qp =
      rule === 'm_plus_1'
        ? resolveQp('month_average', { eventDate: WORKBOOK.deliveryDate, offset: 1 })
        : resolveQp(rule, { month: '2019-04' });
    const { days } = await quoteDaysOf(tenant, referenceId, qp);
    return planHedgingLines(kg, days, await priceQuoteDays(tenant, referenceId, days));
  }

  it('AC1 a published price marks the line KNOWN', async () => {
    const lines = await plan(NICKEL_REF, 'm_plus_1', '355000');
    expect(lines).toHaveLength(22);
    expect(lines.every((l) => l.status === 'KNOWN')).toBe(true);
    expect(lines[0]).toMatchObject({ quoteDay: '2019-01-02', priceDate: '2019-01-02' });
    expect(priceFromKg(lines[0]?.price as string, 'mt')).toBe('10440.00');
  });

  it('AC2 an unpublished price takes the last known price and is LAST KNOWN', async () => {
    // Remove 17/01/2019: that day has no quote any more, 16/01 (11.58 USD/kg) stands in.
    await db.execute(
      "DELETE FROM prices WHERE price_date = '2019-01-17' AND metal_reference_id = $1",
      [NICKEL_REF]
    );
    const lines = await plan(NICKEL_REF, 'm_plus_1', '355000');
    const gap = lines.find((l) => l.quoteDay === '2019-01-17');
    expect(gap).toMatchObject({ status: 'LAST_KNOWN', priceDate: '2019-01-16' });
    expect(priceFromKg(gap?.price as string, 'mt')).toBe('11580.00');
    expect(lines.filter((l) => l.status === 'KNOWN')).toHaveLength(21);
    expect(pricingLinePrice(lines).status).toBe('LAST_KNOWN');
  });

  it('AC2 before any price has been published a line is UNPRICED and the pricing line has no price', async () => {
    await db.execute('DELETE FROM prices WHERE metal_reference_id = $1', [COBALT_REF]);
    const none = await plan(COBALT_REF, 'fixed_month', '35500');
    expect(none.every((l) => l.status === 'UNPRICED' && l.price === null)).toBe(true);
    expect(pricingLinePrice(none)).toEqual({ price: null, status: 'UNPRICED' });
    expect(none).toHaveLength(7);
  });

  it('AC3 the pricing line price is the average of its hedging lines: 11,454.55 USD/t Ni and 33.3214 USD/kg Co', async () => {
    const ni = pricingLinePrice(await plan(NICKEL_REF, 'm_plus_1', '355000'));
    expect(ni.status).toBe('KNOWN');
    expect(priceFromKg(ni.price as string, 'mt')).toBe('11454.55');
    expect(Number(ni.price)).toBeCloseTo(Number(WORKBOOK.finalNickel.average), 9);

    const co = pricingLinePrice(await plan(COBALT_REF, 'fixed_month', '35500'));
    expect(co.status).toBe('KNOWN');
    expect(toDecimalString(amount(co.price as string), 4)).toBe('33.3214');
    expect(Number(co.price)).toBeCloseTo(Number(WORKBOOK.finalCobalt.average), 9);
  });

  it('AC3 a price list that does not match the quote days is refused', () => {
    expect(() => planHedgingLines('100', ['2019-01-02', '2019-01-03'], [])).toThrow(RangeError);
  });
});
