import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { qpPrice } from '../checks/qp.server';
import { createContract, listPricingConditions } from '../contracts/contracts.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { qpChip } from './line-tabs';
import { isActive } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

/**
 * Bug 6b1f1136: a month average of a named calendar month (P118317 cobalt final: month_average of April
 * 2019) is stored as month_average with that month, and the engine prices it exactly like fixed_month of
 * the same month: the calendar month average, fixed by the contract (never estimated).
 */
const cobaltFinal = (terms: Record<string, unknown>) => ({
  metalReferenceId: COBALT_REF,
  payablePct: '46',
  ...terms,
});

const contract = (cobalt: Record<string, unknown>) => ({
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  expectedDeliveryMonth: '2018-12',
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
      pricing: [
        {
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'month_average',
          qpOffset: 1,
          qpEvent: 'holding_title_certificate',
        },
        cobaltFinal(cobalt),
      ],
    },
  ],
});

describe('a month average of a named month on the hedging engine', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const cobaltLine = async (contractId: string) => {
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const line = lines.find((l) => l.metal === 'Cobalt');
    if (!line) throw new Error('no cobalt final line');
    return line;
  };
  const quoteDays = async (pricingLineId: string) =>
    (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive).map((l) => l.quoteDay);

  it('AC3 the Glencore P118317 cobalt final line (month_average, April 2019) is saved as month_average 2019-04 and priced on April 2019', async () => {
    const id = await createContract(
      tenant,
      contract({ qpRule: 'month_average', qpMonth: '2019-04' }),
      '2018-11-18'
    );
    const condition = (await listPricingConditions(tenant, id)).find(
      (c) => c.metal === 'Cobalt' && c.kind === 'final'
    );
    expect(condition).toMatchObject({ qpRule: 'month_average', qpMonth: '2019-04', qpEvent: null });
    const line = await cobaltLine(id);
    expect(line).toMatchObject({
      qpRule: 'month_average',
      qpMonth: '2019-04',
      qpStart: '2019-04-01',
      qpEnd: '2019-04-30',
      qpEstimated: false,
    });
    expect(qpChip([line])).toBe('QP fixed by contract');

    // the same quote days and quantities as fixed_month of April 2019
    const fixedId = await createContract(
      tenant,
      contract({ qpRule: 'fixed_month', qpMonth: '2019-04' }),
      '2018-11-18'
    );
    const fixed = await cobaltLine(fixedId);
    expect(fixed).toMatchObject({ qpStart: line.qpStart, qpEnd: line.qpEnd, qpEstimated: false });
    expect(fixed.quantityKg).toBe(line.quantityKg);
    const days = await quoteDays(line.id);
    expect(days.length).toBeGreaterThan(0);
    expect(days.every((d) => d.startsWith('2019-04'))).toBe(true);
    expect(days).toEqual(await quoteDays(fixed.id));

    // the three-way match's QP price is the April 2019 average, as for fixed_month
    const context = {
      kind: 'final' as const,
      deliveryDate: '2018-12-15',
      invoiceDate: '2019-05-10',
    };
    const average = await qpPrice(
      tenant,
      {
        metalReferenceId: COBALT_REF,
        qpRule: 'month_average',
        qpN: null,
        qpOffset: null,
        qpMonth: '2019-04',
        qpEvent: null,
      },
      context
    );
    const fixedAverage = await qpPrice(
      tenant,
      {
        metalReferenceId: COBALT_REF,
        qpRule: 'fixed_month',
        qpN: null,
        qpOffset: null,
        qpMonth: '2019-04',
        qpEvent: null,
      },
      context
    );
    expect(average).not.toBeNull();
    expect(average?.from.startsWith('2019-04')).toBe(true);
    expect(average).toEqual(fixedAverage);
  });

  it('AC1 a month with M+ on month_average is stored as month + M+ (2019-03 and M+1 give 2019-04)', async () => {
    const id = await createContract(
      tenant,
      contract({ qpRule: 'month_average', qpMonth: '2019-03', qpOffset: 1 }),
      '2018-11-18'
    );
    const condition = (await listPricingConditions(tenant, id)).find((c) => c.metal === 'Cobalt');
    expect(condition).toMatchObject({
      qpRule: 'month_average',
      qpMonth: '2019-04',
      qpOffset: null,
    });
    expect(await cobaltLine(id)).toMatchObject({ qpStart: '2019-04-01', qpEnd: '2019-04-30' });
  });

  it('AC2 a month average without a month still follows the delivery month (unchanged)', async () => {
    const id = await createContract(
      tenant,
      contract({ qpRule: 'month_average', qpOffset: 1 }),
      '2018-11-18'
    );
    const condition = (await listPricingConditions(tenant, id)).find((c) => c.metal === 'Cobalt');
    expect(condition).toMatchObject({ qpRule: 'month_average', qpMonth: null, qpOffset: 1 });
    const line = await cobaltLine(id);
    expect(line).toMatchObject({ qpStart: '2019-01-01', qpEnd: '2019-01-31' });
    expect(qpChip([line])).toBe('QP confirmed');
  });
});
