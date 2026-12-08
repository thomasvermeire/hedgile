import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { isConfiguredAdmin, normaliseEmail } from '../tenancy/membership.server.js';
import { requireAdmin, type Role, type Tenant } from '../tenancy/tenant.js';
import type { InviteInput, Member, OrganisationInput } from './members.js';

export {
  inviteInput,
  organisationInput,
  roleInput,
  testModeInput,
  type InviteInput,
  type Member,
  type OrganisationInput,
} from './members.js';

export class LastAdminError extends Error {
  constructor() {
    super('An organisation needs at least one admin');
    this.name = 'LastAdminError';
  }
}

/** A guard of Settings > Access refused the change. `code` says which. */
export type AccessGuard = 'configured-admin' | 'self' | 'other-organisation' | 'not-signed-in';

export class AccessGuardError extends Error {
  constructor(
    public readonly code: AccessGuard,
    message: string
  ) {
    super(message);
    this.name = 'AccessGuardError';
  }
}

export const CONFIGURED_ADMIN_MESSAGE =
  'This admin is set in configuration and cannot be changed here';

export class MemberExistsError extends Error {
  constructor() {
    super('This email is already a member or has been invited');
    this.name = 'MemberExistsError';
  }
}

export async function listMembers(tenant: Tenant): Promise<Member[]> {
  const rows = await tenant.db.query<{
    id: string;
    email: string;
    name: string | null;
    role: Role;
    invited: boolean;
  }>(
    `SELECT m.id, m.email, u.name, m.role, (m.user_id IS NULL) AS invited
     FROM memberships m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.organisation_id = $1 ORDER BY m.email`,
    [tenant.organisationId]
  );
  return rows.map((r) => ({ ...r, invited: Boolean(r.invited) }));
}

export async function getOrganisation(
  tenant: Tenant
): Promise<{ name: string; baseCurrency: string }> {
  const row = await tenant.db.first<{ name: string; baseCurrency: string }>(
    'SELECT name, base_currency AS "baseCurrency" FROM organisations WHERE id = $1',
    [tenant.organisationId]
  );
  if (!row) throw new Error('Organisation not found');
  return row;
}

export async function updateOrganisation(tenant: Tenant, input: OrganisationInput): Promise<void> {
  requireAdmin(tenant);
  const previous = await getOrganisation(tenant);
  await tenant.db.batch([
    sql(
      'UPDATE organisations SET name = $1, base_currency = $2 WHERE id = $3',
      input.name,
      input.baseCurrency,
      tenant.organisationId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'organisation.updated',
      objectType: 'organisation',
      objectId: tenant.organisationId,
      details: { ...input, previous },
    }),
  ]);
}

/**
 * Invite someone by email and role (admin only): a membership with no user yet.
 * Their first LaimonID sign-in with that email claims it.
 */
export async function inviteMember(tenant: Tenant, input: InviteInput): Promise<string> {
  requireAdmin(tenant);
  const email = normaliseEmail(input.email);
  const taken = await tenant.db.first(
    'SELECT 1 FROM memberships WHERE organisation_id = $1 AND email = $2',
    [tenant.organisationId, email]
  );
  if (taken) throw new MemberExistsError();
  const id = newId('mem');
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO memberships (id, organisation_id, user_id, email, role, invited_first_name, invited_last_name)
         VALUES ($1, $2, NULL, $3, $4, $5, $6)`,
        id,
        tenant.organisationId,
        email,
        input.role,
        input.firstName ?? null,
        input.lastName ?? null
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'membership.invited',
        objectType: 'membership',
        objectId: id,
        details: { email, role: input.role },
      }),
    ]);
  } catch (error) {
    // A concurrent invitation of the same email loses the unique constraint.
    if (error instanceof Error && /duplicate key|unique/i.test(error.message)) {
      throw new MemberExistsError();
    }
    throw error;
  }
  return id;
}

export interface MembershipOptions {
  /** `BOOTSTRAP_ADMIN_EMAIL`: that admin of Hedgile is set in configuration and is never changed here. */
  configuredAdminEmail?: string | undefined;
}

interface MembershipRow {
  organisationId: string;
  email: string;
  role: Role;
  userId: string | null;
}

function findMembership(tenant: Tenant, membershipId: string): Promise<MembershipRow | null> {
  return tenant.db.first<MembershipRow>(
    `SELECT organisation_id AS "organisationId", email, role, user_id AS "userId" FROM memberships WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, membershipId]
  );
}

function guardConfigured(current: MembershipRow, options: MembershipOptions): void {
  if (isConfiguredAdmin(current.organisationId, current.email, options.configuredAdminEmail)) {
    throw new AccessGuardError('configured-admin', CONFIGURED_ADMIN_MESSAGE);
  }
}

/** Admins who can actually sign in (an unclaimed invitation or a disabled user does not count), other than one membership. */
async function otherAdmins(tenant: Tenant, membershipId: string): Promise<number> {
  const row = await tenant.db.first<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM memberships
     WHERE organisation_id = $1 AND role = 'admin' AND user_id IS NOT NULL AND id <> $2
       AND user_id IN (SELECT id FROM users WHERE disabled_at IS NULL)`,
    [tenant.organisationId, membershipId]
  );
  return row?.n ?? 0;
}

/** True when the membership exists and is a signed-in admin nobody else could replace. */
async function isLastAdmin(
  tenant: Tenant,
  membershipId: string,
  current: MembershipRow
): Promise<boolean> {
  if (current.role !== 'admin' || current.userId === null) return false;
  return (await otherAdmins(tenant, membershipId)) === 0;
}

/** Throws `LastAdminError` when the membership is the last admin who can sign in. */
export async function ensureAnotherAdmin(tenant: Tenant, membershipId: string): Promise<void> {
  const current = await findMembership(tenant, membershipId);
  if (current && (await isLastAdmin(tenant, membershipId, current))) throw new LastAdminError();
}

/** Change a member's role (admin only). False when the membership is not in this organisation. */
export async function changeRole(
  tenant: Tenant,
  membershipId: string,
  role: Role,
  options: MembershipOptions = {}
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await findMembership(tenant, membershipId);
  if (!current) return false;
  guardConfigured(current, options);
  if (role === 'user' && (await isLastAdmin(tenant, membershipId, current))) {
    throw new LastAdminError();
  }
  await tenant.db.batch([
    sql(
      'UPDATE memberships SET role = $1 WHERE organisation_id = $2 AND id = $3',
      role,
      tenant.organisationId,
      membershipId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'membership.role_changed',
      objectType: 'membership',
      objectId: membershipId,
      details: { email: current.email, role, previousRole: current.role },
    }),
  ]);
  return true;
}

/**
 * Remove a member or withdraw an invitation (admin only). The last admin cannot be
 * removed, nor can you remove yourself when you are the last admin.
 * False when the membership is not in this organisation.
 */
export async function removeMember(
  tenant: Tenant,
  membershipId: string,
  options: MembershipOptions = {}
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await findMembership(tenant, membershipId);
  if (!current) return false;
  guardConfigured(current, options);
  if (await isLastAdmin(tenant, membershipId, current)) throw new LastAdminError();
  await tenant.db.batch([
    sql(
      'DELETE FROM memberships WHERE organisation_id = $1 AND id = $2',
      tenant.organisationId,
      membershipId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: current.userId === null ? 'membership.invitation_withdrawn' : 'membership.removed',
      objectType: 'membership',
      objectId: membershipId,
      details: { email: current.email, role: current.role },
    }),
  ]);
  return true;
}
