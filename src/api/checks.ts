import { Hono } from 'hono';
import { getContractChecks } from '../checks/contract-checks.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** The checks of a contract (shown on its overview). */
api.get('/contracts/:id', async (c) => {
  const checks = await getContractChecks(c.var.tenant, c.req.param('id'));
  if (!checks) throw notFound();
  return c.json(checks);
});

export default api;
