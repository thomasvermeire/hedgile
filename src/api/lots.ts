import { Hono } from 'hono';
import { z } from 'zod';
import { directionSchema } from '../contracts/contracts.js';
import { createLot, getLot, listLots, updateLot } from '../deliveries/deliveries.server.js';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { getActiveQuality } from '../quality/analysis.server.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  deliveryId: z.string().min(1).optional(),
  direction: directionSchema.optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    lots: await listLots(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.deliveryId ? { deliveryId: q.deliveryId } : {}),
      ...(q.direction ? { direction: q.direction } : {}),
    }),
  });
});

api.get('/:id', async (c) => {
  const lot = await getLot(c.var.tenant, c.req.param('id'));
  if (!lot) throw notFound();
  return c.json(lot);
});

/** The quality the lot is valued on: FA if present, else PA, else TA. */
api.get('/:id/active-quality', async (c) => {
  const quality = await getActiveQuality(c.var.tenant, c.req.param('id'));
  if (!quality) throw notFound();
  return c.json(quality);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createLot(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

/** Change a lot (everything but its delivery and posting date); the body is the same as for a new lot. */
api.put('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await getLot(c.var.tenant, id))) throw notFound();
  const body = await readBody(c);
  await guardedWrite(() => updateLot(c.var.tenant, id, body));
  return c.json({ id });
});

export default api;
