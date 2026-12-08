import { Hono } from 'hono';
import { z } from 'zod';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { createCertificate, getCertificate, listCertificates } from '../quality/analysis.server.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
  inspectionLotId: z.string().min(1).optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    certificates: await listCertificates(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.lotId ? { lotId: q.lotId } : {}),
      ...(q.inspectionLotId ? { inspectionLotId: q.inspectionLotId } : {}),
    }),
  });
});

api.get('/:id', async (c) => {
  const certificate = await getCertificate(c.var.tenant, c.req.param('id'));
  if (!certificate) throw notFound();
  return c.json(certificate);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createCertificate(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
