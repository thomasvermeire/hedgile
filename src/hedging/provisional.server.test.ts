import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { kgToUnitAmount, priceFromKg } from '../prices/price-units';
import { amount, toDecimalString } from '../units/decimal';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { WORKBOOK } from './fixtures/quote-table';
import { priceProvisionalQp } from './provisional.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

describe('provisional QP pricing', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const params = { eventDate: WORKBOOK.deliveryDate, n: 10 };

  it('AC2 prices 03-14/12/2018 for the provisional invoice: 8,015 USD/t nickel and 13.8346 USD/lb cobalt', async () => {
    const ni = await priceProvisionalQp(tenant, NICKEL_REF, 'first_n_business_days', params);
    expect(ni).toMatchObject({ qpStart: '2018-12-03', qpEnd: '2018-12-14', status: 'KNOWN' });
    expect(ni.quoteDays).toHaveLength(WORKBOOK.provisional.nickelQuotes);
    expect(priceFromKg(ni.price as string, 'mt')).toBe('8015.00');

    const co = await priceProvisionalQp(tenant, COBALT_REF, 'first_n_business_days', params);
    expect(co.quoteDays).toEqual(['2018-12-05', '2018-12-07', '2018-12-12', '2018-12-14']);
    // The workbook shows 13.83458 USD/lb (30.5 USD/kg at 2.20462 lb/kg); the app's exact factor is
    // 2.20462262 (Settings > Units), which gives 13.83457 at five decimals and 13.8346 as shown.
    expect(priceFromKg(co.price as string, 'lb')).toBe('13.8346');
    expect(toDecimalString(kgToUnitAmount(amount(co.price as string), 'lb'), 5)).toBe('13.83457');
  });

  it('AC3 provisional prices are never stored: no pricing or hedging line is written', async () => {
    await priceProvisionalQp(tenant, NICKEL_REF, 'first_n_business_days', params);
    await priceProvisionalQp(tenant, COBALT_REF, 'first_n_business_days', params);
    const tables = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'metal_%_lines'"
    );
    for (const { table_name } of tables) {
      const row = await db.first<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table_name}`);
      expect(row?.n).toBe(0);
    }
  });

  it('AC4 a spot QP on a day without a quote takes the last known price', async () => {
    // Saturday 05/01/2019: nothing is published; Friday 04/01 (10.92 USD/kg) stands in.
    const saturday = await priceProvisionalQp(tenant, NICKEL_REF, 'spot', {
      eventDate: '2019-01-05',
    });
    expect(saturday).toMatchObject({ status: 'LAST_KNOWN', quoteDays: ['2019-01-05'] });
    expect(saturday.price).toBe('10.920000000000');
    const friday = await priceProvisionalQp(tenant, NICKEL_REF, 'spot', {
      eventDate: '2019-01-04',
    });
    expect(friday.status).toBe('KNOWN');
  });
});
