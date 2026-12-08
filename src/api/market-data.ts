import { Hono } from 'hono';
import { getReference } from '../master-data/references.server.js';
import { getPricePage } from '../prices/prices.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** One metal reference (Market Data > Metals page): `{ reference: { id, metal, name, source } }`. */
api.get('/metals/:referenceId', async (c) => {
  const reference = await getReference(c.var.tenant, c.req.param('referenceId'));
  if (!reference) throw notFound();
  return c.json({ reference });
});

/**
 * The page of one metal reference: its unit, the source and time of the latest update, and every
 * price newest first (shown in the reference's unit, with the stored USD/kg next to it).
 */
api.get('/metals/:referenceId/prices', async (c) => {
  const page = await getPricePage(c.var.tenant, c.req.param('referenceId'));
  if (!page) throw notFound();
  return c.json(page);
});

export default api;
