import { describe, expect, it } from 'vitest';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';

const count = async (db: TestDb, table: string) =>
  (
    await db.first<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ${table} WHERE organisation_id = 'org_hedgile'`
    )
  )?.n;

describe('db/reset-demo.sql', () => {
  it('restores the start state and keeps users, memberships and other organisations', async () => {
    const db = await createTestDb();
    await db.exec(`
      INSERT INTO organisations (id, slug, name) VALUES ('org_rival', 'rival', 'Rival');
      INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'i', 's', 'a@x.test');
      INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ('m1', 'org_hedgile', 'u1', 'a@x.test', 'admin');
      INSERT INTO companies (id, organisation_id, name) VALUES ('c_extra', 'org_hedgile', 'Made during the demo');
      INSERT INTO companies (id, organisation_id, name) VALUES ('c_rival', 'org_rival', 'Rival data');
      UPDATE organisations SET name = 'Renamed', base_currency = 'EUR', test_mode = true WHERE id = 'org_hedgile';
      INSERT INTO value_provenance (id, organisation_id, object_type, object_id, field, value, trigger, mode) VALUES ('p1', 'org_hedgile', 'contract', 'c1', 'price', '1', 'manual', 'manual');
    `);

    await runSqlFile(db, 'db/reset-demo.sql');
    await runSqlFile(db, 'db/reset-demo.sql'); // can run again

    expect(
      await db.first(
        "SELECT name, base_currency AS c, test_mode AS t FROM organisations WHERE id = 'org_hedgile'"
      )
    ).toEqual({ name: 'Hedgile', c: 'USD', t: false });
    expect(
      await db.query(
        "SELECT name FROM companies WHERE organisation_id = 'org_hedgile' ORDER BY name"
      )
    ).toEqual([{ name: 'Hedgile Limited' }]);
    expect(await count(db, 'materials')).toBe(3);
    expect(await count(db, 'business_partners')).toBe(2);
    expect(await count(db, 'metal_references')).toBe(2);
    expect(await count(db, 'metals')).toBe(2);
    expect(await count(db, 'book_metals')).toBe(2);
    expect(await count(db, 'book_metal_periods')).toBe(2);
    expect(await count(db, 'publication_calendars')).toBe(2);
    expect(await count(db, 'publication_holidays')).toBe(10);
    expect(await count(db, 'quality_stages')).toBe(8);
    expect(
      (
        await db.first<{ value: string }>(
          "SELECT value FROM organisation_parameters WHERE organisation_id = 'org_hedgile' AND key = 'three_way_match_tolerance_pct'"
        )
      )?.value
    ).toBe('5');
    expect(await count(db, 'extraction_drafts')).toBe(0);
    // Only the seeded prices have provenance: what the user made during the demo is gone.
    expect(
      (
        await db.first<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM value_provenance WHERE organisation_id = 'org_hedgile' AND object_type <> 'price'"
        )
      )?.n
    ).toBe(0);
    expect(await count(db, 'prices')).toBe(57); // Excel prices 01/11/2018 to 31/12/2018
    expect(await count(db, 'memberships')).toBe(1);
    expect(
      (await db.first<{ name: string }>("SELECT name FROM companies WHERE id = 'c_rival'"))?.name
    ).toBe('Rival data');
    await db.close();
  });
});
