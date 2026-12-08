import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import {
  applyMigrations,
  findDatabaseUrl,
  parseDevVars,
  readMigrationFiles,
  type MigrationClient,
} from '../../scripts/migrate';

const silent = { info: () => undefined };

/** PGlite behind the runner's client shape: no params means a script (several statements allowed). */
function pgliteClient(pg: PGlite): MigrationClient {
  return {
    async query(text, params) {
      if (params && params.length > 0) return { rows: (await pg.query(text, params)).rows };
      const results = await pg.exec(text);
      return { rows: results[results.length - 1]?.rows ?? [] };
    },
  };
}

const files = () => readMigrationFiles('migrations');

describe('applyMigrations', () => {
  it('applies every file on a fresh database, and a second run applies nothing', async () => {
    const pg = new PGlite();
    const client = pgliteClient(pg);
    const first = await applyMigrations(client, files(), silent);
    expect(first).toEqual(files().map((f) => f.name));
    expect(await applyMigrations(client, files(), silent)).toEqual([]);
    const rows = (await pg.query('SELECT name FROM schema_migrations')).rows;
    expect(rows).toHaveLength(files().length);
  });

  it('rolls a failing migration back and keeps the earlier ones', async () => {
    const pg = new PGlite();
    const client = pgliteClient(pg);
    await expect(
      applyMigrations(
        client,
        [
          { name: '0001_a.sql', sql: 'CREATE TABLE a (id INT);' },
          { name: '0002_b.sql', sql: 'CREATE TABLE b (id INT); SELECT * FROM missing;' },
        ],
        silent
      )
    ).rejects.toThrow('0002_b.sql');
    const tables = (
      await pg.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
      )
    ).rows.map((r) => r.table_name);
    expect(tables).toContain('a');
    expect(tables).not.toContain('b');
    expect((await pg.query('SELECT name FROM schema_migrations')).rows).toHaveLength(1);
  });
});

describe('the schema', () => {
  it('gives every organisation-owned table an organisation_id, and seeds Hedgile', async () => {
    const pg = new PGlite();
    await applyMigrations(pgliteClient(pg), files(), silent);
    const tables = (
      await pg.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
      )
    ).rows.map((r) => r.table_name);
    const shared = ['organisations', 'users', 'schema_migrations'];
    const withOrg = (
      await pg.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name = 'organisation_id'`
      )
    ).rows.map((r) => r.table_name);
    for (const table of tables.filter((t) => !shared.includes(t))) {
      expect(withOrg, table).toContain(table);
    }

    const count = async (sql: string) => Number((await pg.query<{ n: number }>(sql)).rows[0]?.n);
    expect(await count("SELECT COUNT(*) AS n FROM organisations WHERE id = 'org_hedgile'")).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM companies')).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM metals')).toBe(2);
    expect(await count('SELECT COUNT(*) AS n FROM book_metal_periods')).toBe(2);
    expect(await count('SELECT COUNT(*) AS n FROM metal_references WHERE active')).toBe(2);
    expect(await count('SELECT COUNT(*) AS n FROM publication_holidays')).toBe(10);
    expect(await count('SELECT COUNT(*) AS n FROM quality_stages')).toBe(8);
    expect(await count('SELECT COUNT(*) AS n FROM organisation_parameters')).toBe(1);
  });

  it('has no password columns and defaults timestamps through now_iso()', async () => {
    const pg = new PGlite();
    await applyMigrations(pgliteClient(pg), files(), silent);
    const columns = (
      await pg.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'users'"
      )
    ).rows.map((r) => r.column_name);
    expect(columns).not.toContain('password_hash');
    expect(columns).toContain('session_version');
    const row = (await pg.query<{ created_at: string }>('SELECT created_at FROM organisations'))
      .rows[0];
    expect(row?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('DATABASE_URL lookup', () => {
  it('prefers the environment and parses .dev.vars lines', () => {
    expect(findDatabaseUrl({ DATABASE_URL: 'postgres://env' }, '/nonexistent')).toBe(
      'postgres://env'
    );
    expect(findDatabaseUrl({}, '/nonexistent')).toBeUndefined();
    expect(parseDevVars('# c\nDATABASE_URL="postgres://x?sslmode=require"\nOTHER=1\n')).toEqual({
      DATABASE_URL: 'postgres://x?sslmode=require',
      OTHER: '1',
    });
  });
});
