import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCalendar } from '../calendars/calendars.server';
import { getProvenance } from '../provenance/provenance.server';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { nextPublicationDay } from './next-date';
import {
  addManualPrice,
  getPricePage,
  nextOpenDate,
  PriceEntryError,
  priceOn,
} from './prices.server';
import { tenantOf } from './test-support';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';

describe('manual entry of the next price', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb(); // organisation Hedgile with the LME and MB references and calendars
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    await db.execute('DELETE FROM prices'); // these tests bring their own prices
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ('prc_last', 'org_hedgile', $1, '2018-12-31', 11.1, 'upload', '2026-12-01')`,
      [LME]
    );
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'user');
  });

  afterEach(async () => {
    await db.close();
  });

  const entry = (over: Record<string, string> = {}) => ({
    date: '2019-01-02',
    value: '11500.25',
    ...over,
  });

  async function rejected(promise: Promise<unknown>): Promise<PriceEntryError> {
    const error = await promise.then(
      () => null,
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(PriceEntryError);
    return error as PriceEntryError;
  }

  it('AC1: proposes the next publication date of the calendar: 02/01/2019 after 31/12/2018 for LME', async () => {
    // 2019-01-01 is a holiday of the LME calendar, so the proposal skips it.
    expect(await nextOpenDate(tenant, LME, NOW)).toBe('2019-01-02');
    expect((await getPricePage(tenant, LME, NOW))?.entry).toEqual({
      nextDate: '2019-01-02',
      today: '2026-12-08',
      testMode: false,
    });
  });

  it('AC1: follows the calendar: Friday to Monday, and Wednesday/Friday for Metal Bulletin cobalt', async () => {
    const lme = await getCalendar(tenant, LME);
    expect(nextPublicationDay(lme!, '2019-01-04')).toBe('2019-01-07'); // Friday -> Monday
    const mb = await getCalendar(tenant, 'ref_mb_co_mbll');
    expect(nextPublicationDay(mb!, '2019-01-02')).toBe('2019-01-04'); // Wednesday -> Friday
    expect(nextPublicationDay(mb!, '2019-01-04')).toBe('2019-01-09'); // Friday -> Wednesday
  });

  it('AC1: moves on to the next date once a price is saved', async () => {
    await addManualPrice(tenant, LME, entry(), NOW);
    expect(await nextOpenDate(tenant, LME, NOW)).toBe('2019-01-03');
  });

  it('AC1: proposes nothing for a reference whose calendar publishes on no day', async () => {
    await db.execute(
      "UPDATE publication_calendars SET weekdays = '' WHERE metal_reference_id = $1",
      [LME]
    );
    expect(await nextOpenDate(tenant, LME, NOW)).toBeNull();
  });

  it('AC2: a saved price records posting date, provenance and appears in the page (chart and table)', async () => {
    const id = await addManualPrice(tenant, LME, entry({ postingDate: '2026-12-07' }), NOW);
    expect(id).not.toBeNull();

    const row = await db.first<{
      price_date: string;
      value: string;
      source_type: string;
      posting_date: string;
      system_date: string;
      created_by: string;
    }>(
      `SELECT price_date, value::text, source_type, posting_date, system_date, created_by FROM prices WHERE id = $1`,
      [id]
    );
    expect(row).toMatchObject({
      price_date: '2019-01-02',
      value: '11.500250000000', // stored in USD/kg
      source_type: 'manual',
      posting_date: '2026-12-07',
      created_by: 'u1',
    });
    expect(row?.system_date).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const provenance = await getProvenance(tenant, 'price', id as string, 'value');
    expect(provenance?.latest).toMatchObject({
      trigger: 'manual',
      mode: 'manual',
      value: '11500.25 USD/t',
      userId: 'u1',
    });

    const page = await getPricePage(tenant, LME, NOW);
    expect(page?.prices[0]).toMatchObject({ date: '2019-01-02', value: '11500.25' });
    expect(page?.source).toMatchObject({ type: 'manual' });
    expect(await priceOn(tenant, LME, '2019-01-02')).toMatchObject({ status: 'KNOWN' });
    const audit = await db.first("SELECT action FROM audit_log WHERE object_id = '" + id + "'");
    expect(audit).toEqual({ action: 'price.entered' });
  });

  it('AC2: the posting date defaults to today', async () => {
    const id = await addManualPrice(tenant, LME, entry(), NOW);
    const row = await db.first<{ posting_date: string }>(
      'SELECT posting_date FROM prices WHERE id = $1',
      [id]
    );
    expect(row?.posting_date).toBe('2026-12-08');
  });

  it('AC2: refuses a date the calendar does not publish on', async () => {
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ date: '2019-01-01' }), NOW))).field
    ).toBe('date'); // holiday
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ date: '2019-01-05' }), NOW))).message
    ).toContain('does not publish on 2019-01-05'); // Saturday
  });

  it('AC2: refuses a date that already has a price, and a date that is not a date', async () => {
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ date: '2018-12-31' }), NOW))).message
    ).toBe('There is already a price for 2018-12-31');
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ date: '2019-02-30' }), NOW))).field
    ).toBe('date');
    expect((await rejected(addManualPrice(tenant, LME, entry({ date: '' }), NOW))).field).toBe(
      'date'
    );
  });

  it('AC2: refuses a bad price: not a number, zero, too many decimals', async () => {
    for (const value of ['abc', '0', '0.00', '-5', '11,500.25', '1.234', '']) {
      expect((await rejected(addManualPrice(tenant, LME, entry({ value }), NOW))).field).toBe(
        'value'
      );
    }
    expect(await db.first("SELECT 1 FROM prices WHERE price_date = '2019-01-02'")).toBeNull();
  });

  it('AC2: a future price date or posting date needs test mode', async () => {
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ date: '2026-12-09' }), NOW))).field
    ).toBe('date');
    expect(
      (await rejected(addManualPrice(tenant, LME, entry({ postingDate: '2026-12-09' }), NOW))).field
    ).toBe('postingDate');
    await db.execute("UPDATE organisations SET test_mode = true WHERE id = 'org_hedgile'");
    expect(
      await addManualPrice(
        tenant,
        LME,
        entry({ date: '2026-12-09', postingDate: '2026-12-09' }),
        NOW
      )
    ).not.toBeNull();
  });

  it('AC2: an unknown reference is null and writes nothing', async () => {
    expect(await addManualPrice(tenant, 'nope', entry(), NOW)).toBeNull();
    expect((await db.first<{ n: number }>('SELECT COUNT(*)::int AS n FROM prices'))?.n).toBe(1);
  });

  it('AC2: a price in USD/lb (cobalt) is stored in USD/kg and shown again in USD/lb', async () => {
    const id = await addManualPrice(
      tenant,
      'ref_mb_co_mbll',
      entry({ date: '2019-01-02', value: '14.1250' }),
      NOW
    );
    const row = await db.first<{ value: string }>('SELECT value::text FROM prices WHERE id = $1', [
      id,
    ]);
    expect(row?.value).toBe('31.140294507500'); // 14.125 lb x 2.20462262
    const page = await getPricePage(tenant, 'ref_mb_co_mbll', NOW);
    expect(page?.prices[0]?.value).toBe('14.1250');
  });
});
