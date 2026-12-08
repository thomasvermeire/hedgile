import { Hono } from 'hono';
import { listAccess, setDisabled } from '../access/access.server.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';
import {
  AccessGuardError,
  changeRole,
  LastAdminError,
  roleInput,
} from '../settings/members.server.js';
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

/** Runs a change and turns a refused guard into a 400 on the field the form shows it at. */
async function guarded(field: string, run: () => Promise<boolean>): Promise<void> {
  try {
    if (!(await run())) throw notFound();
  } catch (error) {
    if (error instanceof LastAdminError || error instanceof AccessGuardError) {
      badRequest(field, error.message);
    }
    throw error;
  }
}

/** Body `{ role }`: Make admin / Make member. Applies on the person's next request. */
api.patch('/:membershipId/role', async (c) => {
  const { role } = await parseJson(c, roleInput);
  const configuredAdminEmail = c.var.config.BOOTSTRAP_ADMIN_EMAIL;
  await guarded('role', () =>
    changeRole(c.var.tenant, c.req.param('membershipId'), role, { configuredAdminEmail })
  );
  return c.json({ ok: true });
});

/** Disable: the person is refused on their next request (browser and Claude); records stay. */
api.post('/:membershipId/disable', async (c) => {
  const configuredAdminEmail = c.var.config.BOOTSTRAP_ADMIN_EMAIL;
  await guarded('person', () =>
    setDisabled(c.var.tenant, c.req.param('membershipId'), true, { configuredAdminEmail })
  );
  return c.json({ ok: true });
});

api.post('/:membershipId/enable', async (c) => {
  const configuredAdminEmail = c.var.config.BOOTSTRAP_ADMIN_EMAIL;
  await guarded('person', () =>
    setDisabled(c.var.tenant, c.req.param('membershipId'), false, { configuredAdminEmail })
  );
  return c.json({ ok: true });
});

export default api;
