import { Hono } from 'hono';
import { guardedWrite } from '../deliveries/api-support.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import { listEligibleLots } from '../strategic/eligible.server.js';
import { eligibleQuery } from '../strategic/strategic.js';

/**
 * Strategic inventory: the eligible lots, the preview with totals and the auditor notice, Laimon's memo draft,
 * and the booking of the build-up. Thin: the rules live in src/strategic.
 */
const api = new Hono<AppEnv>();

/** Purchased lots of a company and metal that are final in quantity and price, cheapest first. */
api.get('/lots', async (c) => {
  const q = parseQuery(c, eligibleQuery);
  return c.json({
    lots: await guardedWrite(() => listEligibleLots(c.var.tenant, q.companyId, q.metal)),
  });
});

export default api;
