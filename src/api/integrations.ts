import { Hono } from 'hono';
import { getIntegrations } from '../integrations/integrations.server.js';
import type { AppEnv } from '../server/types.js';
import { requireAdmin } from '../tenancy/tenant.js';

const integrations = new Hono<AppEnv>();

// Settings > Integrations is for admins only: a member gets 403.
integrations.use('*', async (c, next) => {
  requireAdmin(c.var.tenant);
  await next();
});

/** Status of each integration; document storage is probed live on every call. */
integrations.get('/', async (c) => {
  return c.json(await getIntegrations(c.env, new URL(c.req.url).origin, c.var.config.LOG_LEVEL));
});

export default integrations;
