import type { Db } from '../db/client';

/**
 * Cloudflare counts every database call of a request as a subrequest (Neon over HTTP: one fetch per query,
 * one per `batch`), and work handed to `waitUntil` counts in the same request. The free Workers plan allows
 * 50 per request; past that every further call fails with 'Too many subrequests'.
 */
export const WORKER_SUBREQUEST_LIMIT = 50;
/** What one request may use in tests, with room below the Worker's limit. */
export const SUBREQUEST_BUDGET = 40;

/** The database as the Worker sees it, counting every round trip. Reset `calls` before a request. */
export function countingDb(db: Db): Db & { calls: number } {
  const counted = {
    calls: 0,
    query: <T>(text: string, params?: readonly unknown[]) => {
      counted.calls++;
      return db.query<T>(text, params);
    },
    first: <T>(text: string, params?: readonly unknown[]) => {
      counted.calls++;
      return db.first<T>(text, params);
    },
    execute: (text: string, params?: readonly unknown[]) => {
      counted.calls++;
      return db.execute(text, params);
    },
    batch: (statements: Parameters<Db['batch']>[0]) => {
      counted.calls++;
      return db.batch(statements);
    },
  };
  return counted;
}
