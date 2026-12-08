import { Hono } from 'hono';
import { z } from 'zod';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import {
  createInspectionLot,
  getInspectionLot,
  listInspectionLots,
} from '../quality/analysis.server.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  deliveryId: z.string().min(1).optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    inspectionLots: await listInspectionLots(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.deliveryId ? { deliveryId: q.deliveryId } : {}),
    }),
  });
});

api.get('/:id', async (c) => {
  const inspectionLot = await getInspectionLot(c.var.tenant, c.req.param('id'));
  if (!inspectionLot) throw notFound();
  return c.json(inspectionLot);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createInspectionLot(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
