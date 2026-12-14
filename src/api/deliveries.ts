import { Hono } from 'hono';
import { z } from 'zod';
import { directionSchema } from '../contracts/contracts.js';
import {
  createDelivery,
  getDelivery,
  getDeliveryOutturn,
  listDeliveries,
  updateDeliveryDeclared,
  updateDeliveryReferences,
} from '../deliveries/deliveries.server.js';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  callOffId: z.string().min(1).optional(),
  direction: directionSchema.optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    deliveries: await listDeliveries(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.callOffId ? { callOffId: q.callOffId } : {}),
      ...(q.direction ? { direction: q.direction } : {}),
    }),
  });
});

/** A delivery with what its lots add up to and, once it has lots, declared vs lots (outturn). */
api.get('/:id', async (c) => {
  const delivery = await getDelivery(c.var.tenant, c.req.param('id'));
  if (!delivery) throw notFound();
  return c.json({ ...delivery, ...(await getDeliveryOutturn(c.var.tenant, delivery)) });
});

/** Replace the declared figures of a delivery (weight, unit, source, H2O %, assays, stage). */
api.put('/:id/declared', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  await guardedWrite(() =>
    updateDeliveryDeclared(c.var.tenant, c.req.param('id'), body, postingDate)
  );
  return c.json({ id: c.req.param('id') });
});

/** Replace the shipment references of a delivery (B/L number and date, vessel, shipment number, place of loading). */
api.put('/:id/references', async (c) => {
  const body = await readBody(c);
  await guardedWrite(() => updateDeliveryReferences(c.var.tenant, c.req.param('id'), body));
  return c.json({ id: c.req.param('id') });
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createDelivery(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
