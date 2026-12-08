import { Hono } from 'hono';
import { listRecentChanges } from '../access/changes.server.js';
import type { AppEnv } from '../server/types.js';
import { requireAdmin } from '../tenancy/tenant.js';

const api = new Hono<AppEnv>();

// Admins only, and read only: this is the whole API of the log. There is deliberately no route
// that edits, shortens or deletes it (a test walks the route table to keep it that way).
api.use('*', async (c, next) => {
  requireAdmin(c.var.tenant);
  await next();
});

/** Role, access and admin-setting changes of the admin's organisation, newest first. */
api.get('/', async (c) => c.json({ changes: await listRecentChanges(c.var.tenant) }));

export default api;
