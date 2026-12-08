import { describe, expect, it } from 'vitest';
import { getCalendar } from '../calendars/calendars.server';
import { publicationDays } from '../calendars/publication-days';
import { getProvenance } from '../provenance/provenance.server';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import { getPricePage } from './prices.server';
import { tenantOf } from './test-support';

const LME = 'ref_lme_ni_cash';
const MB = 'ref_mb_co_mbll';

async function checkSeed(db: TestDb) {
  await seedOrgWithUser(db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
  }).catch(() => undefined); // already there on the second pass
  const tenant = tenantOf(db, 'org_hedgile', 'u1');
  for (const ref of [LME, MB]) {
    const dates = (
      await db.query<{ d: string }>(
        'SELECT price_date AS d FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2 ORDER BY 1',
        ['org_hedgile', ref]
      )
    ).map((r) => r.d);
    const calendar = await getCalendar(tenant, ref);
    // Every publication day from 01/11/2018 to 31/12/2018 has a price, and nothing else does.
    expect(dates).toEqual(publicationDays(calendar!, '2018-11-01', '2018-12-31'));
  }
  const range = await db.first<{ first: string; last: string; n: number }>(
    `SELECT MIN(price_date) AS first, MAX(price_date) AS last, COUNT(*)::int AS n
       FROM prices WHERE organisation_id = 'org_hedgile'`
  );
  return { tenant, range };
}

describe('AC3 seed: Excel prices from 01/11/2018 to 31/12/2018 only', () => {
  it('AC3: the migrations load every publication day of both references, 01/11/2018 to 31/12/2018, and nothing later', async () => {
    const db = await createTestDb();
    const { tenant, range } = await checkSeed(db);
    expect(range).toEqual({ first: '2018-11-01', last: '2018-12-31', n: 41 + 16 });
    // January 2019 is left to be typed or uploaded live.
    expect(
      await db.first(
        "SELECT 1 FROM prices WHERE price_date >= '2019-01-01' OR price_date < '2018-11-01'"
      )
    ).toBeNull();
    const page = await getPricePage(tenant, LME, new Date('2026-12-08T10:00:00Z'));
    expect(page?.prices[0]?.date).toBe('2018-12-31');
    expect(page?.entry.nextDate).toBe('2019-01-02'); // the first date to add live
    await db.close();
  });

  it('AC3: the seed holds the Excel Metal Quote Table values (USD/kg), including the MB holiday on 26/12/2018', async () => {
    const db = await createTestDb();
    await checkSeed(db);
    const kg = async (ref: string, date: string) =>
      (
        await db.first<{ v: string }>(
          'SELECT value::float8::text AS v FROM prices WHERE metal_reference_id = $1 AND price_date = $2',
          [ref, date]
        )
      )?.v ?? null;
    expect(await kg(LME, '2018-11-01')).toBe('11.555');
    expect(await kg(LME, '2018-11-02')).toBe('11.98');
    expect(await kg(LME, '2018-11-05')).toBe('11.68');
    expect(await kg(MB, '2018-11-02')).toBe('44.5');
    expect(await kg(MB, '2018-11-07')).toBe('42');
    expect(await kg(MB, '2018-11-28')).toBe('34');
    expect(await kg(MB, '2018-12-26')).toBeNull(); // the Excel marks it a bank holiday for MB
    await db.close();
  });

  it('AC3: the demo reset brings the same prices back', async () => {
    const db = await createTestDb();
    await db.execute('DELETE FROM prices');
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ('prc_live', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-02', 11.5, 'manual', '2026-12-08')`
    );
    await runSqlFile(db, 'db/reset-demo.sql');
    await runSqlFile(db, 'db/reset-demo.sql'); // can run again
    const { range } = await checkSeed(db);
    expect(range).toEqual({ first: '2018-11-01', last: '2018-12-31', n: 41 + 16 });
    expect(await db.first("SELECT 1 FROM prices WHERE id = 'prc_live'")).toBeNull();
    await db.close();
  });

  it('AC3: every seeded price has provenance (automatic, market, from the Excel table) and a unit', async () => {
    const db = await createTestDb();
    const { tenant } = await checkSeed(db);
    const price = await db.first<{ id: string }>(
      "SELECT id FROM prices WHERE metal_reference_id = 'ref_lme_ni_cash' AND price_date = '2018-11-01'"
    );
    const why = await getProvenance(tenant, 'price', price!.id, 'value');
    expect(why?.latest).toMatchObject({
      trigger: 'market',
      mode: 'automatic',
      formula: 'uploaded price',
    });
    expect(why?.latest.value).toMatch(/^\d+\.\d\d USD\/t$/);
    expect(
      (
        await db.first<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM value_provenance WHERE object_type = 'price'"
        )
      )?.n
    ).toBe(57);
    const cobalt = await db.first<{ unit: string }>(
      "SELECT price_unit AS unit FROM metal_references WHERE id = 'ref_mb_co_mbll'"
    );
    expect(cobalt?.unit).toBe('lb');
    await db.close();
  });
});
