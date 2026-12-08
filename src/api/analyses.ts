import { Hono } from 'hono';
import { z } from 'zod';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { createAnalysis, getAnalysis, listAnalyses } from '../quality/analysis.server.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    analyses: await listAnalyses(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.lotId ? { lotId: q.lotId } : {}),
    }),
  });
});

api.get('/:id', async (c) => {
  const analysis = await getAnalysis(c.var.tenant, c.req.param('id'));
  if (!analysis) throw notFound();
  return c.json(analysis);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createAnalysis(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
