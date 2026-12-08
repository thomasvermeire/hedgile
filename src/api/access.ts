import { Hono } from 'hono';
import { listAccess } from '../access/access.server.js';
import type { AppEnv } from '../server/types.js';
import { requireAdmin } from '../tenancy/tenant.js';

const api = new Hono<AppEnv>();

// Settings > Access is for admins only: a member gets 403 on every route here.
api.use('*', async (c, next) => {
  requireAdmin(c.var.tenant);
  await next();
});

/** The people of the signed-in admin's organisation, how they got in, role and last seen. */
api.get('/', async (c) => {
  return c.json(
    await listAccess(c.var.tenant, { configuredAdminEmail: c.var.config.BOOTSTRAP_ADMIN_EMAIL })
  );
});

export default api;
