import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../db/ids';
import type { Tenant } from '../tenancy/tenant';
import { seedNickelReference, tenantOf } from './test-support';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { getPricePage, priceOn } from './prices.server';
import { priceFromKg, priceToKg } from './price-units';

describe('prices read', () => {
  let db: TestDb;
  let tenant: Tenant;
  let ref: string;

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_t',
      orgName: 'T',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    ref = await seedNickelReference(db, 'org_t');
    tenant = tenantOf(db, 'org_t', 'u1');
  });

  afterEach(async () => {
    await db.close();
  });

  async function insert(
    date: string,
    usdPerTonne: string,
    source: 'manual' | 'upload' = 'upload',
    fileName: string | null = null
  ) {
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, file_name, posting_date)
       VALUES ($1, 'org_t', $6, $2, $3, $4, $5, '2026-12-08')`,
      [newId('prc'), date, priceToKg(usdPerTonne, 'mt'), source, fileName, ref]
    );
  }

  it('priceOn is KNOWN on a published date and LAST KNOWN on a later one', async () => {
    await insert('2018-12-27', '11000.00');
    await insert('2018-12-28', '11100.50');
    expect(await priceOn(tenant, ref, '2018-12-28')).toEqual({
      value: '11.100500000000',
      status: 'KNOWN',
      date: '2018-12-28',
    });
    // Saturday: no price, the Friday one stands in.
    const saturday = await priceOn(tenant, ref, '2018-12-29');
    expect(saturday).toMatchObject({ status: 'LAST_KNOWN', date: '2018-12-28' });
    expect(priceFromKg(saturday?.value ?? '', 'mt')).toBe('11100.50');
  });

  it('priceOn is null before the first price and for an unknown reference', async () => {
    await insert('2018-12-27', '11000.00');
    expect(await priceOn(tenant, ref, '2018-12-26')).toBeNull();
    expect(await priceOn(tenant, 'ref_nope', '2018-12-28')).toBeNull();
  });

  it('the page lists prices newest first in the reference unit, with the latest update as source', async () => {
    await insert('2018-12-27', '11000.00', 'upload', 'quotes.csv');
    await insert('2018-12-28', '11100.50', 'manual');
    await insert('2018-12-26', '10900.25', 'upload', 'quotes.csv');
    const page = await getPricePage(tenant, ref);
    expect(page?.unitLabel).toBe('USD/t');
    expect(page?.prices.map((p) => [p.date, p.value])).toEqual([
      ['2018-12-28', '11100.50'],
      ['2018-12-27', '11000.00'],
      ['2018-12-26', '10900.25'],
    ]);
    // The last row written was the one of 2018-12-26 (an upload), whatever its date.
    expect(page?.source).toMatchObject({ type: 'upload', fileName: 'quotes.csv' });
    expect(await getPricePage(tenant, 'ref_nope')).toBeNull();
  });

  it('the page has no source before the first price', async () => {
    expect((await getPricePage(tenant, ref))?.source).toBeNull();
  });
});
