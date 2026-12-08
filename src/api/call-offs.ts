import { Hono } from 'hono';
import { z } from 'zod';
import { directionSchema } from '../contracts/contracts.js';
import { createCallOff, getCallOff, listCallOffs } from '../deliveries/deliveries.server.js';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  direction: directionSchema.optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    callOffs: await listCallOffs(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.direction ? { direction: q.direction } : {}),
    }),
  });
});

api.get('/:id', async (c) => {
  const callOff = await getCallOff(c.var.tenant, c.req.param('id'));
  if (!callOff) throw notFound();
  return c.json(callOff);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createCallOff(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
