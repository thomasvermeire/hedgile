import { neon } from '@neondatabase/serverless';

/**
 * One SQL statement with Postgres placeholders ($1, $2, ...).
 * Build it with `sql('SELECT ... WHERE id = $1', id)`.
 */
export interface Statement {
  text: string;
  params: readonly unknown[];
}

export function sql(text: string, ...params: unknown[]): Statement {
  return { text, params };
}

/**
 * The database as the app sees it: Neon Postgres in production
 * (`neonDb`), PGlite with the real migrations in tests (`src/test/db.ts`).
 *
 * Postgres gotchas for code ported from D1/SQLite:
 * - camelCase aliases must be quoted: `sort_order AS "sortOrder"` (unquoted folds to lowercase).
 * - COUNT(*) and BIGINT come back as strings: cast with `::int`.
 * - NUMERIC comes back as a string (that is what we want for exact decimals).
 * - Booleans are real booleans; JSONB comes back parsed.
 */
export interface Db {
  /** All rows. */
  query<T>(text: string, params?: readonly unknown[]): Promise<T[]>;
  /** The first row, or null. */
  first<T>(text: string, params?: readonly unknown[]): Promise<T | null>;
  /** Run a write; returns the number of rows it changed. */
  execute(text: string, params?: readonly unknown[]): Promise<number>;
  /** Run statements atomically in one transaction (all or nothing); returns each one's rows. */
  batch(statements: readonly Statement[]): Promise<Record<string, unknown>[][]>;
}

/** Neon Postgres over HTTP: one round trip per query, transactions via `batch`. */
export function neonDb(connectionString: string): Db {
  const client = neon(connectionString, { fullResults: true });
  const run = async (text: string, params: readonly unknown[] = []) =>
    client.query(text, [...params]);
  return {
    async query<T>(text: string, params?: readonly unknown[]) {
      return (await run(text, params)).rows as T[];
    },
    async first<T>(text: string, params?: readonly unknown[]) {
      return ((await run(text, params)).rows[0] as T | undefined) ?? null;
    },
    async execute(text: string, params?: readonly unknown[]) {
      return (await run(text, params)).rowCount ?? 0;
    },
    async batch(statements: readonly Statement[]) {
      if (statements.length === 0) return [];
      const results = await client.transaction((tx) =>
        statements.map((s) => tx.query(s.text, [...s.params]))
      );
      return results.map((r) => r.rows as Record<string, unknown>[]);
    },
  };
}
