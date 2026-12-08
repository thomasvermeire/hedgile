import { isConfiguredAdmin, normaliseEmail } from '../tenancy/membership.server.js';
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import {
  AccessGuardError,
  CONFIGURED_ADMIN_MESSAGE,
  ensureAnotherAdmin,
  removeMember,
} from '../settings/members.server.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import type {
  AccessPerson,
  AccessSource,
  AccessView,
  MemberRole,
  PendingMember,
} from './access.js';

export * from './access.js';
export { isConfiguredAdmin };

interface Row {
  membershipId: string;
  userId: string | null;
  email: string;
  name: string | null;
  role: MemberRole;
  accessSource: 'invitation' | 'bootstrap';
  createdAt: string;
  lastSeenAt: string | null;
  lastSignInAt: string | null;
  disabledAt: string | null;
  firstName: string | null;
  lastName: string | null;
}

function sourceOf(row: Row, organisationId: string, configured: string | undefined): AccessSource {
  return row.accessSource === 'bootstrap' ||
    isConfiguredAdmin(organisationId, row.email, configured)
    ? 'configured'
    : 'invitation';
}

function latest(a: string | null, b: string | null): string | null {
  if (a && b) return a > b ? a : b;
  return a ?? b;
}

/**
 * Everyone of the tenant's organisation (and nobody else): people who signed in with LaimonID,
 * and named members who have not yet. Admin only.
 */
export async function listAccess(
  tenant: Tenant,
  options: { configuredAdminEmail: string | undefined }
): Promise<AccessView> {
  requireAdmin(tenant);
  const rows = await tenant.db.query<Row>(
    `SELECT m.id AS "membershipId", m.user_id AS "userId", m.email, u.name, m.role,
            m.access_source AS "accessSource", m.created_at AS "createdAt",
            u.last_seen_at AS "lastSeenAt", u.last_sign_in_at AS "lastSignInAt",
            u.disabled_at AS "disabledAt",
            m.invited_first_name AS "firstName", m.invited_last_name AS "lastName"
     FROM memberships m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.organisation_id = $1
     ORDER BY m.email`,
    [tenant.organisationId]
  );
  const people: AccessPerson[] = [];
  const pending: PendingMember[] = [];
  for (const row of rows) {
    const source = sourceOf(row, tenant.organisationId, options.configuredAdminEmail);
    if (row.userId === null) {
      pending.push({
        membershipId: row.membershipId,
        email: row.email,
        role: row.role,
        source,
        invitedAt: row.createdAt,
        firstName: row.firstName,
        lastName: row.lastName,
      });
    } else {
      people.push({
        membershipId: row.membershipId,
        userId: row.userId,
        email: row.email,
        name: row.name,
        role: row.role,
        source,
        lastSeenAt: latest(row.lastSeenAt, row.lastSignInAt),
        disabled: row.disabledAt !== null,
        configured: isConfiguredAdmin(
          tenant.organisationId,
          row.email,
          options.configuredAdminEmail
        ),
        isYou: row.userId === tenant.userId,
      });
    }
  }
  const configured = options.configuredAdminEmail?.trim();
  return {
    people,
    pending,
    configuration: { configuredAdminEmail: configured ? normaliseEmail(configured) : null },
  };
}

/**
 * Disable or enable a person (admin only). Disabling is on the user, so it holds in every
 * organisation they belong to, and `requireTenant` (the one shared check, also for the Claude
 * connector) refuses their next request; nothing of theirs is deleted. Guards:
 *  - the admin set in configuration cannot be changed here;
 *  - nobody can disable themselves;
 *  - someone in several organisations can only be changed by an admin of all of them;
 *  - the last admin who can sign in cannot be disabled.
 * False when the membership is not in this organisation.
 */
export async function setDisabled(
  tenant: Tenant,
  membershipId: string,
  disabled: boolean,
  options: { configuredAdminEmail: string | undefined }
): Promise<boolean> {
  requireAdmin(tenant);
  const target = await tenant.db.first<{
    userId: string | null;
    email: string;
    role: MemberRole;
    disabledAt: string | null;
  }>(
    `SELECT m.user_id AS "userId", m.email, m.role, u.disabled_at AS "disabledAt"
     FROM memberships m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.organisation_id = $1 AND m.id = $2`,
    [tenant.organisationId, membershipId]
  );
  if (!target) return false;
  if (target.userId === null) {
    throw new AccessGuardError('not-signed-in', 'Nobody has signed in with this invitation yet');
  }
  if (isConfiguredAdmin(tenant.organisationId, target.email, options.configuredAdminEmail)) {
    throw new AccessGuardError('configured-admin', CONFIGURED_ADMIN_MESSAGE);
  }
  if (disabled) {
    if (target.userId === tenant.userId) {
      throw new AccessGuardError('self', 'You cannot disable yourself');
    }
  }
  const orgs = await tenant.db.query<{ organisationId: string; adminHere: boolean }>(
    `SELECT m.organisation_id AS "organisationId",
            EXISTS (SELECT 1 FROM memberships a
                    WHERE a.organisation_id = m.organisation_id AND a.user_id = $2
                      AND a.role = 'admin') AS "adminHere"
     FROM memberships m WHERE m.user_id = $1`,
    [target.userId, tenant.userId]
  );
  if (orgs.some((o) => !o.adminHere)) {
    throw new AccessGuardError(
      'other-organisation',
      'This person is in other organisations too: only an admin of all of them can change them'
    );
  }
  if (disabled) await ensureAnotherAdmin(tenant, membershipId);
  if ((target.disabledAt !== null) === disabled) return true; // already in that state

  await tenant.db.batch([
    disabled
      ? sql(
          'UPDATE users SET disabled_at = $2 WHERE id = $1 AND disabled_at IS NULL',
          target.userId,
          new Date().toISOString()
        )
      : sql('UPDATE users SET disabled_at = NULL WHERE id = $1', target.userId),
    ...orgs.map((o) =>
      auditStatement({
        organisationId: o.organisationId,
        userId: tenant.userId,
        action: disabled ? 'user.disabled' : 'user.enabled',
        objectType: 'user',
        objectId: target.userId,
        details: { email: target.email, disabled: disabled, previousDisabled: !disabled },
      })
    ),
  ]);
  return true;
}

/** The refused-because-it-is-claimed case of `revokeInvitation`. */
export class InvitationClaimedError extends Error {
  constructor() {
    super('This person has already signed in; disable them instead of revoking the invitation');
    this.name = 'InvitationClaimedError';
  }
}

/**
 * Revoke a pending invitation (admin only): the membership with no user behind it is deleted and
 * `membership.invitation_withdrawn` is audited in the same batch, so that email can no longer
 * sign in. A membership somebody already claimed is refused. False when it is not in this
 * organisation.
 */
export async function revokeInvitation(tenant: Tenant, membershipId: string): Promise<boolean> {
  requireAdmin(tenant);
  const target = await tenant.db.first<{ userId: string | null }>(
    'SELECT user_id AS "userId" FROM memberships WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, membershipId]
  );
  if (!target) return false;
  if (target.userId !== null) throw new InvitationClaimedError();
  return removeMember(tenant, membershipId);
}
