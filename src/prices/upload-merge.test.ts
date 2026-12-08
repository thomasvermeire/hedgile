import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCalendar } from '../calendars/calendars.server';
import { publicationDays } from '../calendars/publication-days';
import { getProvenance } from '../provenance/provenance.server';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { averageIn, monthlyAverages } from './averages';
import { addManualPrice, getPricePage } from './prices.server';
import { priceToKg } from './price-units';
import { tenantOf } from './test-support';
import { uploadPrices } from './upload.server';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';
const NI = 'LME Nickel Cash Settlement (USD/t)';

/**
 * January 2019 for LME nickel: 22 publishing days whose prices average exactly 11,454.55 USD/t
 * (eleven pairs 11,454.55 +/- n x 10.25).
 */
function januaryPrices(days: string[]): Map<string, string> {
  expect(days).toHaveLength(22);
  return new Map(
    days.map((day, k) => {
      const step = (Math.floor(k / 2) + 1) * 1025; // cents
      const cents = 1145455 + (k % 2 === 0 ? step : -step);
      return [day, (cents / 100).toFixed(2)];
    })
  );
}

describe('price upload keeps matching manual entries', () => {
  let db: TestDb;
  let tenant: Tenant;
  let bucket: ReturnType<typeof createTestR2>;
  let january: Map<string, string>;
  let februaryToOctober: string[];

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'user');
    bucket = createTestR2();
    const calendar = await getCalendar(tenant, LME);
    january = januaryPrices(publicationDays(calendar!, '2019-01-01', '2019-01-31'));
    februaryToOctober = publicationDays(calendar!, '2019-02-01', '2019-10-31');
  });

  afterEach(async () => {
    await db.close();
  });

  /** The Excel quote table for January to October 2019: January as given, the rest at 12,000. */
  function fileText(overrides: Record<string, string> = {}): string {
    const rows = [...january.entries()].map(([d, v]) => `${d},${overrides[d] ?? v}`);
    for (const d of februaryToOctober) rows.push(`${d},12000.00`);
    return [`Date,${NI}`, ...rows, ''].join('\n');
  }

  const upload = (csv: string) =>
    uploadPrices(
      tenant,
      bucket,
      {
        fileName: 'Metal Quote Table 2019.csv',
        contentType: 'text/csv',
        bytes: new TextEncoder().encode(csv).buffer as ArrayBuffer,
        referenceId: LME,
      },
      NOW
    );

  /** The first three January prices, typed in by hand as in the hackathon. */
  async function typeInThree(): Promise<string[]> {
    const ids: string[] = [];
    for (const [date, value] of [...january.entries()].slice(0, 3)) {
      ids.push((await addManualPrice(tenant, LME, { date, value }, NOW)) as string);
    }
    return ids;
  }

  it('AC1: uploading January to October keeps the manual January entries that match and adds the missing dates', async () => {
    const ids = await typeInThree();
    const report = await upload(fileText());
    expect(report).toMatchObject({
      kept: 3,
      conflicts: [],
      skipped: [],
      added: 22 - 3 + februaryToOctober.length,
    });
    // The typed entries are untouched: still manual, no file, same provenance.
    for (const id of ids) {
      const row = await db.first<{ source_type: string; attachment_id: string | null }>(
        'SELECT source_type, attachment_id FROM prices WHERE id = $1',
        [id]
      );
      expect(row).toEqual({ source_type: 'manual', attachment_id: null });
      const why = await getProvenance(tenant, 'price', id, 'value');
      expect(why?.latest.trigger).toBe('manual');
      expect(why?.history).toEqual([]);
    }
    // One price per date, nothing doubled.
    const count = await db.first<{ n: number; d: number }>(
      `SELECT COUNT(*)::int AS n, COUNT(DISTINCT price_date)::int AS d FROM prices WHERE metal_reference_id = $1 AND price_date >= '2019-01-01'`,
      [LME]
    );
    expect(count).toEqual({ n: 22 + februaryToOctober.length, d: 22 + februaryToOctober.length });
    // Uploading the same file again changes nothing.
    const again = await upload(fileText());
    expect(again).toMatchObject({ added: 0, kept: 22 + februaryToOctober.length, conflicts: [] });
  });

  it('AC1: a typed price matches the file price whatever the number of decimals written', async () => {
    const [first] = [...january.keys()] as [string];
    // 11,500.5 typed by hand, 11500.50 in the file: the same price.
    await addManualPrice(tenant, LME, { date: first, value: '11500.5' }, NOW);
    const report = await upload(fileText({ [first]: '11500.50' }));
    expect(report?.kept).toBe(1);
    expect(report?.conflicts).toEqual([]);
  });

  it('AC2: differing values are listed with the price that stays, not silently overwritten', async () => {
    const ids = await typeInThree();
    const [d1, d2, d3] = [...january.keys()];
    const report = await upload(fileText({ [d2 as string]: '11999.99' }));
    expect(report?.kept).toBe(2);
    expect(report?.conflicts).toEqual([
      {
        reference: 'LME Nickel Cash Settlement',
        date: d2,
        line: 3, // header is line 1, d1 is line 2
        existing: january.get(d2 as string),
        existingSource: 'manual',
        incoming: '11999.99',
      },
    ]);
    // The typed price is still what it was, with its provenance and without the file.
    const row = await db.first<{ price: string; source_type: string }>(
      'SELECT value::text AS price, source_type FROM prices WHERE id = $1',
      [ids[1]]
    );
    expect(row?.source_type).toBe('manual');
    expect(row?.price).toBe(priceToKg(january.get(d2 as string) as string, 'mt'));
    expect((await getProvenance(tenant, 'price', ids[1] as string, 'value'))?.history).toEqual([]);
    // The others around it were still added.
    expect(report?.added).toBe(22 - 3 + februaryToOctober.length);
    expect(d1 && d3).toBeTruthy();
  });

  it('AC2: a conflict with an earlier upload is listed too, as upload', async () => {
    await upload(fileText());
    const [d1] = [...january.keys()];
    const report = await upload(fileText({ [d1 as string]: '1.00' }));
    expect(report?.conflicts).toMatchObject([
      { date: d1, existingSource: 'upload', incoming: '1.00' },
    ]);
  });

  it('AC3: January Ni average shows 11,454.55 USD/t, whether the prices were typed or uploaded', async () => {
    await typeInThree();
    await upload(fileText());
    const page = await getPricePage(tenant, LME, NOW);
    const jan = page?.averages.find((a) => a.month === '2019-01');
    expect(page?.unitLabel).toBe('USD/t');
    expect(jan).toEqual({ month: '2019-01', average: '11454.55', count: 22 });
    // Newest month first; the seeded November and December 2018 follow at the end.
    expect(page?.averages.map((a) => a.month).slice(0, 2)).toEqual(['2019-10', '2019-09']);
    expect(page?.averages.map((a) => a.month).slice(-3)).toEqual(['2019-01', '2018-12', '2018-11']);
  });

  it('AC3: averages are exact until the end and rounded once, half up', () => {
    // 11 + 12 = 23 / 2 = 11.5 kg => 11,500 USD/t; no intermediate rounding of 0.0115 USD/kg
    expect(averageIn(['11', '12'], 'mt')).toBe('11500.00');
    // 3 values in USD/lb: the mean 10/3 kg is converted and rounded only at the end
    expect(averageIn(['10', '0', '0'], 'lb')).toBe('1.5120');
    expect(averageIn([], 'mt')).toBeNull();
    expect(
      monthlyAverages(
        [
          { date: '2019-01-02', valueKg: '11' },
          { date: '2019-02-01', valueKg: '12' },
          { date: '2019-01-03', valueKg: '13' },
        ],
        'kg'
      )
    ).toEqual([
      { month: '2019-02', average: '12.00000', count: 1 },
      { month: '2019-01', average: '12.00000', count: 2 },
    ]);
  });
});
