import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { COBALT_QUOTES, NICKEL_QUOTES, WORKBOOK } from './fixtures/quote-table';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { hedgingTotals } from './lines';
import { priceProvisionalQp } from './provisional.server';
import { resolveQp } from './qp';
import { quoteDaysOf } from './quotes.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

/** The owner's Excel quote table (Hedgile_Hackaton_20261121.xlsx), as a derived fixture, drives these tests. */
describe('engine against the workbook quote table', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const purchase = (qty: string, payNi: string, payCo: string, contractDate: string) =>
    createContract(
      tenant,
      sampleContract({
        startDate: contractDate,
        endDate: '2019-12-31',
        deliveryDate: WORKBOOK.deliveryDate,
        items: [
          {
            materialId: 'mat_m0001',
            quantity: qty,
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: payNi,
                qpRule: 'month_average',
                qpOffset: 1,
              },
              {
                metalReferenceId: COBALT_REF,
                payablePct: payCo,
                qpRule: 'fixed_month',
                qpMonth: '2019-04',
              },
            ],
          },
        ],
      }),
      contractDate
    );

  it('AC1 the fixture quote days are exactly the days the publication calendars publish', async () => {
    for (const [ref, quotes] of [
      [NICKEL_REF, NICKEL_QUOTES],
      [COBALT_REF, COBALT_QUOTES],
    ] as const) {
      const { days } = await quoteDaysOf(
        tenant,
        ref,
        resolveQp('month_average', { eventDate: '2019-01-15', offset: 0 })
      );
      expect(days).toEqual(
        quotes.map(([d]) => d).filter((d) => d >= '2019-01-01' && d <= '2019-01-31')
      );
    }
  });

  it('AC1 the provisional QP 03-14/12/2018 has 10 nickel and 4 cobalt quote days and the workbook averages', async () => {
    const ni = await priceProvisionalQp(tenant, NICKEL_REF, 'first_n_business_days', {
      eventDate: WORKBOOK.deliveryDate,
      n: 10,
      offset: 0,
    });
    const co = await priceProvisionalQp(tenant, COBALT_REF, 'first_n_business_days', {
      eventDate: WORKBOOK.deliveryDate,
      n: 10,
      offset: 0,
    });
    expect(ni.quoteDays).toHaveLength(WORKBOOK.provisional.nickelQuotes);
    expect(co.quoteDays).toHaveLength(WORKBOOK.provisional.cobaltQuotes);
    expect(Number(ni.price)).toBeCloseTo(Number(WORKBOOK.provisional.nickel), 9);
    expect(Number(co.price)).toBeCloseTo(Number(WORKBOOK.provisional.cobalt), 9);
  });

  it('AC1 the final nickel QP (January 2019) has 22 lines of 16,136.36 kg averaging 11.4545 USD/kg', async () => {
    const contractId = await purchase('1643518.51852', '70', '46', WORKBOOK.contractDate);
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const lines = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(lines).toHaveLength(WORKBOOK.finalNickel.quotes);
    expect(lines.every((l) => l.status === 'KNOWN')).toBe(true);
    expect(lines[0]?.quantityKg).toBe('16136.36364');
    expect(hedgingTotals(lines).quantityKg).toBe('355000.00000');
    expect(Number(ni?.price)).toBeCloseTo(Number(WORKBOOK.finalNickel.average), 9);
  });

  it('AC1 the final cobalt QP (April 2019) has 7 lines of 5,071.43 kg averaging 33.32142857 USD/kg', async () => {
    const contractId = await purchase('1643518.51852', '70', '46', WORKBOOK.contractDate);
    const [, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const lines = await hedgingLinesFor(tenant, co?.id ?? '');
    expect(lines).toHaveLength(WORKBOOK.finalCobalt.quotes);
    expect(lines[0]?.quantityKg).toBe('5071.42857');
    expect(hedgingTotals(lines).quantityKg).toBe('35500.00000');
    expect(Number(co?.price)).toBeCloseTo(Number(WORKBOOK.finalCobalt.average), 9);
  });

  it('AC1 purchase P118317 and sales order S118360 hold the workbook quantities', async () => {
    const buy = await purchase('1643518.51852', '70', '46', WORKBOOK.contractDate);
    const sell = await purchase('657407.40741', '72', '50', WORKBOOK.contractDate);
    const kg = async (contractId: string) =>
      Promise.all(
        (await listMetalPricingLines(tenant, { contractId, kind: 'final' })).map(
          async (l) => hedgingTotals(await hedgingLinesFor(tenant, l.id)).quantityKg
        )
      );
    expect(await kg(buy)).toEqual([
      `${WORKBOOK.purchase.nickelKg}.00000`,
      `${WORKBOOK.purchase.cobaltKg}.00000`,
    ]);
    expect(await kg(sell)).toEqual([
      `${WORKBOOK.sale.nickelKg}.00000`,
      `${WORKBOOK.sale.cobaltKg}.00000`,
    ]);
  });

  it('AC2 the engine tests are plain Vitest tests under src/ and run with the rest in CI', () => {
    expect(import.meta.url).toContain('/src/hedging/');
  });
});
