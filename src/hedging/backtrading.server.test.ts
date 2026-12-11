import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { lineRowClassName } from './backtrading';
import { WORKBOOK } from './fixtures/quote-table';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

describe('backtrading lines', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  /** Nickel on M+1 (January 2019) and cobalt on April 2019, entered on `postingDate`. */
  const enter = (postingDate: string) =>
    createContract(
      tenant,
      sampleContract({
        startDate: WORKBOOK.contractDate,
        endDate: '2019-12-31',
        deliveryDate: WORKBOOK.deliveryDate,
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1000000',
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: '70',
                qpRule: 'month_average',
                qpOffset: 1,
              },
              {
                metalReferenceId: COBALT_REF,
                payablePct: '46',
                qpRule: 'fixed_month',
                qpMonth: '2019-04',
              },
            ],
          },
        ],
      }),
      postingDate
    );

  it('AC1 lines entered after their QP start carry a backtrading flag', async () => {
    // Entered 15/01/2019: the January QP started on 01/01, the April QP has not started.
    const contractId = await enter('2019-01-15');
    const [ni, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(ni).toMatchObject({ metal: 'Nickel', qpStart: '2019-01-01', backtrading: true });
    expect(co).toMatchObject({ metal: 'Cobalt', qpStart: '2019-04-01', backtrading: false });
    const nickel = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(nickel.length).toBeGreaterThan(0);
    expect(nickel.every((l) => l.backtrading)).toBe(true);
    expect((await hedgingLinesFor(tenant, co?.id ?? '')).some((l) => l.backtrading)).toBe(false);
  });

  it('AC1 lines entered before their QP start, or on the day it starts, are not backtrading', async () => {
    const early = await enter(WORKBOOK.contractDate);
    expect(
      (await listMetalPricingLines(tenant, { contractId: early, kind: 'final' })).map(
        (l) => l.backtrading
      )
    ).toEqual([false, false]);
    const onTheDay = await enter('2019-01-01');
    const [ni] = await listMetalPricingLines(tenant, { contractId: onTheDay, kind: 'final' });
    expect(ni?.backtrading).toBe(false);
  });

  it('AC2 backtrading rows of the pricing and hedging line tables get the light red row class', async () => {
    const contractId = await enter('2019-01-15');
    const [ni, co] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    expect(lineRowClassName(ni ?? { backtrading: false })).toBe('row row--backtrading');
    expect(lineRowClassName(co ?? { backtrading: true })).toBe('row');
    const [hedging] = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(lineRowClassName(hedging ?? { backtrading: false })).toBe('row row--backtrading');
  });
});
