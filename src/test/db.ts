/**
 * A real Postgres for tests: PGlite in memory, loaded with every migration
 * in migrations/ (in order). Implements the app's `Db` interface.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Db, Statement } from '../db/client.js';

export interface TestDb extends Db {
  /** Run a script of several statements (e.g. db/reset-demo.sql). */
  exec(script: string): Promise<void>;
  close(): Promise<void>;
}

function wrap(pg: PGlite): TestDb {
  return {
    async query<T>(text: string, params: readonly unknown[] = []) {
      return (await pg.query<T>(text, [...params])).rows;
    },
    async first<T>(text: string, params: readonly unknown[] = []) {
      return (await pg.query<T>(text, [...params])).rows[0] ?? null;
    },
    async execute(text: string, params: readonly unknown[] = []) {
      return (await pg.query(text, [...params])).affectedRows ?? 0;
    },
    async batch(statements: readonly Statement[]) {
      return pg.transaction(async (tx) => {
        const results: Record<string, unknown>[][] = [];
        for (const s of statements) {
          results.push((await tx.query<Record<string, unknown>>(s.text, [...s.params])).rows);
        }
        return results;
      });
    },
    async exec(script: string) {
      await pg.exec(script);
    },
    async close() {
      await pg.close();
    },
  };
}

export function migrationFiles(): string[] {
  const dir = join(process.cwd(), 'migrations');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => join(dir, f));
}

export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();
  for (const file of migrationFiles()) await pg.exec(readFileSync(file, 'utf8'));
  return wrap(pg);
}

/** Run a .sql file from the repository (e.g. db/reset-demo.sql) against a test database. */
export async function runSqlFile(db: TestDb, path: string): Promise<void> {
  await db.exec(readFileSync(join(process.cwd(), path), 'utf8'));
}
