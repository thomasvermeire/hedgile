import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { normaliseEmail } from '../tenancy/membership.server.js';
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
      details: input,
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
        'INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ($1, $2, NULL, $3, $4)',
        id,
        tenant.organisationId,
        email,
        input.role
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

interface MembershipRow {
  email: string;
  role: Role;
  userId: string | null;
}

function findMembership(tenant: Tenant, membershipId: string): Promise<MembershipRow | null> {
  return tenant.db.first<MembershipRow>(
    `SELECT email, role, user_id AS "userId" FROM memberships WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, membershipId]
  );
}

/** Admins who can actually sign in (an unclaimed invitation does not count), other than one membership. */
async function otherAdmins(tenant: Tenant, membershipId: string): Promise<number> {
  const row = await tenant.db.first<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM memberships
     WHERE organisation_id = $1 AND role = 'admin' AND user_id IS NOT NULL AND id <> $2`,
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

/** Change a member's role (admin only). False when the membership is not in this organisation. */
export async function changeRole(
  tenant: Tenant,
  membershipId: string,
  role: Role
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await findMembership(tenant, membershipId);
  if (!current) return false;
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
      details: { email: current.email, role },
    }),
  ]);
  return true;
}

/**
 * Remove a member or withdraw an invitation (admin only). The last admin cannot be
 * removed, nor can you remove yourself when you are the last admin.
 * False when the membership is not in this organisation.
 */
export async function removeMember(tenant: Tenant, membershipId: string): Promise<boolean> {
  requireAdmin(tenant);
  const current = await findMembership(tenant, membershipId);
  if (!current) return false;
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
