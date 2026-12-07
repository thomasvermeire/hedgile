import { Hono } from 'hono';
import { getReference } from '../master-data/references.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** One metal reference (Market Data > Metals page): `{ reference: { id, metal, name, source } }`. */
api.get('/metals/:referenceId', async (c) => {
  const reference = await getReference(c.var.tenant, c.req.param('referenceId'));
  if (!reference) throw notFound();
  return c.json({ reference });
});

export default api;
