import type { Db } from '../db/client.js';
import type { Role } from './tenant.js';

export const HEDGILE_ORG_ID = 'org_hedgile';

export interface Membership {
  organisationId: string;
  organisationName: string;
  role: Role;
}

/** Emails are compared lower-cased and trimmed everywhere. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The user's membership of one organisation, or null when they have none there. */
export async function findMembership(
  db: Db,
  userId: string,
  organisationId: string
): Promise<Membership | null> {
  return db.first<Membership>(
    `SELECT m.organisation_id AS "organisationId", o.name AS "organisationName", m.role AS role
     FROM memberships m JOIN organisations o ON o.id = m.organisation_id
     WHERE m.user_id = $1 AND m.organisation_id = $2`,
    [userId, organisationId]
  );
}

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

/** Every organisation the user belongs to, by name. */
export async function listMembershipsOf(db: Db, userId: string): Promise<Membership[]> {
  return db.query<Membership>(
    `SELECT m.organisation_id AS "organisationId", o.name AS "organisationName", m.role AS role
     FROM memberships m JOIN organisations o ON o.id = m.organisation_id
     WHERE m.user_id = $1
     ORDER BY o.name, m.organisation_id`,
    [userId]
  );
}
