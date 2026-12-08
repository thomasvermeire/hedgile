import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../test/db';
import { buildArchitecture } from './layout';

function diskMigrations(): Record<string, string> {
  const dir = join(process.cwd(), 'migrations');
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => [`migrations/${f}`, readFileSync(join(dir, f), 'utf8')])
  );
}

describe('data architecture against the database', () => {
  it('AC3: the tables and foreign keys read from the migrations are those of the database', async () => {
    const db = await createTestDb();
    const rows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    await db.close();
    const model = buildArchitecture(diskMigrations());
    expect(model.entities.map((e) => e.table.name).sort()).toEqual(
      rows.map((r) => r.table_name).sort()
    );
    // every foreign key of the database is a link of the page
    const fks = await (async () => {
      const again = await createTestDb();
      const found = await again.query<{ child: string; parent: string; col: string }>(
        `SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent,
                a.attname AS col
           FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'f'`
      );
      await again.close();
      return found;
    })();
    for (const fk of fks) {
      expect(
        model.links.some(
          (l) => l.child === fk.child && l.parent === fk.parent && l.column === fk.col
        ),
        `${fk.child}.${fk.col} -> ${fk.parent}`
      ).toBe(true);
    }
    expect(model.links).toHaveLength(fks.length);
  });
});
