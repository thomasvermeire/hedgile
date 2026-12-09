import { Hono } from 'hono';
import { listAttachments } from '../master-data/attachments.server.js';
import { companyInput } from '../master-data/companies.js';
import {
  createCompany,
  getCompany,
  listCompanyRows,
  updateCompany,
} from '../master-data/companies.server.js';
import { notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** All companies and their attachments (document links shown on the cards). */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  const [companies, attachments] = await Promise.all([
    listCompanyRows(tenant),
    listAttachments(tenant, 'company'),
  ]);
  return c.json({
    companies,
    attachments: attachments.map((a) => ({ id: a.id, objectId: a.objectId, filename: a.filename })),
  });
});

api.get('/:id', async (c) => {
  const company = await getCompany(c.var.tenant, c.req.param('id'));
  if (!company) throw notFound();
  return c.json(company);
});

api.post('/', async (c) => {
  const input = await parseJson(c, companyInput);
  const id = await createCompany(c.var.tenant, input);
  return c.json({ id }, 201);
});

api.put('/:id', async (c) => {
  const input = await parseJson(c, companyInput);
  if (!(await updateCompany(c.var.tenant, c.req.param('id'), input))) throw notFound();
  return c.json({ id: c.req.param('id') });
});

export default api;
