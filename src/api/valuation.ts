import { Hono } from 'hono';
import type { AppEnv } from '../server/types.js';
import { listCompanyValuations } from '../settings/valuation.server.js';

const api = new Hono<AppEnv>();

/** The stock valuation method of each legal entity (read-only). */
api.get('/', async (c) => c.json({ valuations: await listCompanyValuations(c.var.tenant) }));

export default api;
