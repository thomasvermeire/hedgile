import { Hono } from 'hono';
import { getAppVersion } from '../versioning/version.js';
import type { AppEnv } from './types.js';

/** Public liveness check: the Worker runs and can reach its database. */
const health = new Hono<AppEnv>();

health.get('/', async (c) => {
  let database: 'up' | 'down' = 'up';
  try {
    await c.var.db.first('SELECT 1 AS ok');
  } catch (error) {
    database = 'down';
    c.var.logger.error('Health check: database unreachable', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const ok = database === 'up';
  return c.json({ ok, database, version: getAppVersion().version }, ok ? 200 : 503, {
    'Cache-Control': 'no-store',
  });
});

export default health;
