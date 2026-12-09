import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { NotDemoOrganisationError, resetDemoData } from '../demo/reset.server.js';
import { getTestMode, setTestMode } from '../posting/test-mode.server.js';
import { notFound, badRequest } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';
import {
  AccessGuardError,
  changeRole,
  getOrganisation,
  inviteMember,
  inviteInput,
  LastAdminError,
  listMembers,
  MemberExistsError,
  organisationInput,
  removeMember,
  roleInput,
  testModeInput,
  updateOrganisation,
} from '../settings/members.server.js';

const api = new Hono<AppEnv>();

/** Settings > General: the organisation, test mode and the members (invited ones included). */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  return c.json({
    organisation: await getOrganisation(tenant),
    testMode: await getTestMode(tenant),
    members: await listMembers(tenant),
    isAdmin: tenant.role === 'admin',
  });
});

/** Admin only. Body `{ name, baseCurrency }`. */
api.put('/organisation', async (c) => {
  await updateOrganisation(c.var.tenant, await parseJson(c, organisationInput));
  return c.json({ ok: true });
});

/** Admin only. Body `{ testMode: boolean }`. */
api.put('/test-mode', async (c) => {
  const { testMode } = await parseJson(c, testModeInput);
  await setTestMode(c.var.tenant, testMode);
  return c.json({ testMode });
});

/** Admin only. Body `{ email, role }`: an invitation, claimed on the first LaimonID sign-in. */
api.post('/members', async (c) => {
  const input = await parseJson(c, inviteInput);
  try {
    const id = await inviteMember(c.var.tenant, input);
    return c.json({ id }, 201);
  } catch (error) {
    if (error instanceof MemberExistsError) badRequest('email', error.message);
    throw error;
  }
});

/** Admin only. Body `{ role }`. The last admin cannot be demoted. */
api.patch('/members/:id', async (c) => {
  const { role } = await parseJson(c, roleInput);
  try {
    const configuredAdminEmail = c.var.config.BOOTSTRAP_ADMIN_EMAIL;
    if (!(await changeRole(c.var.tenant, c.req.param('id'), role, { configuredAdminEmail }))) {
      throw notFound();
    }
  } catch (error) {
    if (error instanceof LastAdminError || error instanceof AccessGuardError) {
      badRequest('role', error.message);
    }
    throw error;
  }
  return c.json({ ok: true });
});

/** Admin only. Removes a member or withdraws an invitation; the last admin cannot be removed. */
api.delete('/members/:id', async (c) => {
  try {
    const configuredAdminEmail = c.var.config.BOOTSTRAP_ADMIN_EMAIL;
    if (!(await removeMember(c.var.tenant, c.req.param('id'), { configuredAdminEmail }))) {
      throw notFound();
    }
  } catch (error) {
    if (error instanceof LastAdminError || error instanceof AccessGuardError) {
      badRequest('role', error.message);
    }
    throw error;
  }
  return c.json({ ok: true });
});

export default api;

/**
 * Admin only. Resets the demo organisation to its start state (the same reset as `pnpm db:reset`)
 * and records `demo.reset` in the audit trail. A member gets 403; another organisation 409.
 */
api.post('/reset-demo', async (c) => {
  const tenant = c.var.tenant;
  try {
    const result = await resetDemoData(
      tenant,
      { userId: tenant.userId, email: tenant.email },
      c.env.ATTACHMENTS
    );
    return c.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof NotDemoOrganisationError) {
      throw new HTTPException(409, {
        res: Response.json(
          { error: 'conflict', message: error.message, issues: { resetDemo: error.message } },
          { status: 409 }
        ),
      });
    }
    throw error;
  }
});
