import { HEDGILE_ORG_ID, normaliseEmail } from '../tenancy/membership.server.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import type {
  AccessPerson,
  AccessSource,
  AccessView,
  MemberRole,
  PendingMember,
} from './access.js';

export * from './access.js';

/**
 * True when the membership is the admin named in deployment configuration: the configured email
 * in the Hedgile organisation (the only place the bootstrap admin is created).
 */
export function isConfiguredAdmin(
  organisationId: string,
  email: string,
  configuredAdminEmail: string | undefined
): boolean {
  return (
    organisationId === HEDGILE_ORG_ID &&
    configuredAdminEmail !== undefined &&
    configuredAdminEmail.trim() !== '' &&
    normaliseEmail(configuredAdminEmail) === normaliseEmail(email)
  );
}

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
            u.last_seen_at AS "lastSeenAt", u.last_sign_in_at AS "lastSignInAt"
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
