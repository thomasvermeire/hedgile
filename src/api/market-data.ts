import { Hono } from 'hono';
import { getReference } from '../master-data/references.server.js';
import { addManualPrice, getPricePage, PriceEntryError } from '../prices/prices.server.js';
import { badRequest, notFound } from '../server/http.js';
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
  const page = await getPricePage(c.var.tenant, c.req.param('referenceId'), c.var.deps.now());
  if (!page) throw notFound();
  return c.json(page);
});

/**
 * Type in one price (the entry row). Body `{ date, value, postingDate? }`, the value in the
 * reference's unit. 201 `{ id }`; 400 on the field that cannot be accepted (a date the calendar does
 * not publish on, a date that already has a price, a future date outside test mode, a bad price).
 */
api.post('/metals/:referenceId/prices', async (c) => {
  const body: unknown = await c.req.json().catch(() => undefined);
  try {
    const id = await addManualPrice(
      c.var.tenant,
      c.req.param('referenceId'),
      body,
      c.var.deps.now()
    );
    if (!id) throw notFound();
    return c.json({ id }, 201);
  } catch (error) {
    if (error instanceof PriceEntryError) badRequest(error.field, error.message);
    throw error;
  }
});

export default api;
