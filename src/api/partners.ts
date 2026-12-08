import { Hono } from 'hono';
import { z } from 'zod';
import { notFound } from '../server/http.js';
import { parseJson, parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import {
  createPartner,
  getPartner,
  listPartners,
  partnerInput,
  updatePartner,
} from '../partners/partners.server.js';
import { partnerRoleSchema } from '../partners/partners.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({ role: partnerRoleSchema.optional() });
const createBody = partnerInput.extend({ role: partnerRoleSchema });

/** Vendors and customers; `?role=vendor` or `?role=customer` narrows the list (e.g. a contract's picker). */
api.get('/', async (c) => {
  const { role } = parseQuery(c, listQuery);
  return c.json({ partners: await listPartners(c.var.tenant, role ? { role } : {}) });
});

api.get('/:id', async (c) => {
  const partner = await getPartner(c.var.tenant, c.req.param('id'));
  if (!partner) throw notFound();
  return c.json(partner);
});

api.post('/', async (c) => {
  const { role, ...input } = await parseJson(c, createBody);
  return c.json({ id: await createPartner(c.var.tenant, role, input) }, 201);
});

api.put('/:id', async (c) => {
  const input = await parseJson(c, partnerInput);
  if (!(await updatePartner(c.var.tenant, c.req.param('id'), input))) throw notFound();
  return c.json({ id: c.req.param('id') });
});

export default api;
