/**
 * Applies the SQL files in migrations/ to the Neon database, in order, once each.
 *   pnpm db:migrate                 apply pending migrations
 *   pnpm db:migrate -- --reset-demo then reset the demo organisation (src/demo: the rule list + db/reset-demo.sql)
 * DATABASE_URL comes from the environment, or from .dev.vars when it is not set.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Pool, neonConfig } from '@neondatabase/serverless';
import { buildResetStatements } from '../src/demo/reset-plan.js';
import { DEMO_ORGANISATION_ID } from '../src/demo/reset-rules.js';
import { createLogger } from '../src/utils/logger.js';

export interface MigrationFile {
  name: string;
  sql: string;
}

/** The little of a Postgres client the runner needs (Neon's Client, PGlite behind an adapter). */
export interface MigrationClient {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface Reporter {
  info(message: string, context?: Record<string, unknown>): void;
}

/** Read `*.sql` files from a directory, sorted by name. */
export function readMigrationFiles(dir: string): MigrationFile[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

/** Apply the files not yet recorded in schema_migrations, each in its own transaction. Returns their names. */
export async function applyMigrations(
  client: MigrationClient,
  files: MigrationFile[],
  log: Reporter = createLogger('info')
): Promise<string[]> {
  await client.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT)'
  );
  const done = new Set(
    (await client.query('SELECT name FROM schema_migrations')).rows.map(
      (r) => (r as { name: string }).name
    )
  );
  const applied: string[] = [];
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(file.name)) continue;
    await client.query('BEGIN');
    try {
      await client.query(file.sql);
      await client.query('INSERT INTO schema_migrations (name, applied_at) VALUES ($1, $2)', [
        file.name,
        new Date().toISOString(),
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(
        `Migration ${file.name} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }
    applied.push(file.name);
    log.info('applied migration', { name: file.name });
  }
  if (applied.length === 0) log.info('no pending migrations');
  return applied;
}

/** Parse KEY=value lines of a .dev.vars file (comments and blank lines ignored, quotes stripped). */
export function parseDevVars(text: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || line.trim().startsWith('#')) continue;
    vars[match[1] as string] = (match[2] as string).replace(/^(['"])(.*)\1$/, '$2');
  }
  return vars;
}

export function findDatabaseUrl(
  env: Record<string, string | undefined>,
  devVarsPath = '.dev.vars'
): string | undefined {
  if (env['DATABASE_URL']) return env['DATABASE_URL'];
  if (!existsSync(devVarsPath)) return undefined;
  return parseDevVars(readFileSync(devVarsPath, 'utf8'))['DATABASE_URL'] || undefined;
}

async function main(): Promise<void> {
  const log = createLogger('info');
  const url = findDatabaseUrl(process.env);
  if (!url) {
    log.error('DATABASE_URL is not set: export it or add it to .dev.vars (Neon connection string)');
    process.exitCode = 1;
    return;
  }
  neonConfig.webSocketConstructor = globalThis.WebSocket;
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await applyMigrations(client, readMigrationFiles(join(process.cwd(), 'migrations')), log);
    if (process.argv.includes('--reset-demo')) {
      await client.query('BEGIN');
      try {
        const seed = readFileSync(join(process.cwd(), 'db', 'reset-demo.sql'), 'utf8');
        for (const statement of buildResetStatements(DEMO_ORGANISATION_ID, seed, {
          userId: null,
          email: 'pnpm db:reset',
        })) {
          await client.query(statement.text, [...statement.params]);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      log.info('demo data reset (files in storage are only removed by the Settings button)');
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    createLogger('error').error('migration failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = 1;
  });
}
