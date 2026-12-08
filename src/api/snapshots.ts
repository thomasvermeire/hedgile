import { Hono } from 'hono';
import { z } from 'zod';
import { getContractSummary } from '../contracts/contracts.server.js';
import { guardedWrite } from '../deliveries/api-support.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseQuery } from '../server/validate.js';
import { getWaterfall, listSnapshots } from '../snapshots/snapshots.server.js';

const api = new Hono<AppEnv>();

/** The value snapshots of a contract, one per event, in the order the events were recorded. */
api.get('/contracts/:id', async (c) => {
  const tenant = c.var.tenant;
  const contractId = c.req.param('id');
  if (!(await getContractSummary(tenant, contractId))) throw notFound();
  return c.json({ snapshots: await listSnapshots(tenant, contractId) });
});

const waterfallQuery = z.object({
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
});

/**
 * The variance waterfall of a contract between two of its events (default: Contracting to the Final
 * invoice). `waterfall` is null while the contract has no pair of events to compare. A start that
 * is the final invoice, or an end that does not come after the start, is a 400.
 */
api.get('/contracts/:id/waterfall', async (c) => {
  const tenant = c.var.tenant;
  const contractId = c.req.param('id');
  if (!(await getContractSummary(tenant, contractId))) throw notFound();
  const q = parseQuery(c, waterfallQuery);
  const waterfall = await guardedWrite(() =>
    getWaterfall(tenant, contractId, { startId: q.start, endId: q.end })
  );
  return c.json({ events: await listSnapshots(tenant, contractId), waterfall });
});

export default api;
