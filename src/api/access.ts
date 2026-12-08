import { Hono } from 'hono';
import {
  InvitationClaimedError,
  listAccess,
  revokeInvitation,
  setDisabled,
} from '../access/access.server.js';
import { composeInvitation } from '../mail/invitation.js';
import { createLoggingMailer } from '../mail/mailer.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';
import {
  AccessGuardError,
  changeRole,
  getOrganisation,
  inviteInput,
  inviteMember,
  LastAdminError,
  MemberExistsError,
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

/**
 * Invite someone: body `{ email, role?, firstName?, lastName? }`. Their first LaimonID sign-in
 * with that (verified) email claims it. Hedgile has no email provider yet: the message is handed
 * to the mailer (which only logs) and returned, with `sent: false`, so the admin can send it.
 * 409 when the email is already a member or already invited.
 */
api.post('/invitations', async (c) => {
  const tenant = c.var.tenant;
  const input = await parseJson(c, inviteInput);
  let id: string;
  try {
    id = await inviteMember(tenant, input);
  } catch (error) {
    if (error instanceof MemberExistsError) {
      return c.json(
        {
          error: 'exists',
          issues: { email: 'This email is already a member or has been invited' },
        },
        409
      );
    }
    throw error;
  }
  const organisation = await getOrganisation(tenant);
  const message = composeInvitation({
    to: input.email,
    firstName: input.firstName,
    organisationName: organisation.name,
    appUrl: `${new URL(c.req.url).origin}/`,
  });
  const { sent } = await (c.var.deps.mailer ?? createLoggingMailer()).send(message);
  return c.json({ id, sent, message: { subject: message.subject, text: message.text } }, 201);
});

/** Revoke a pending invitation. A membership somebody already claimed is refused (409). */
api.delete('/invitations/:membershipId', async (c) => {
  try {
    if (!(await revokeInvitation(c.var.tenant, c.req.param('membershipId')))) throw notFound();
  } catch (error) {
    if (error instanceof InvitationClaimedError) {
      return c.json({ error: 'claimed', issues: { person: error.message } }, 409);
    }
    throw error;
  }
  return c.json({ ok: true });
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
