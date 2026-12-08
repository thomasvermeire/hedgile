import { audit, auditStatement } from '../db/audit.js';
import { sql, type Db, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { HEDGILE_ORG_ID, normaliseEmail } from './membership.server.js';

/** What LaimonID says about the person (from the verified id token). */
export interface SignInClaims {
  issuer: string;
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export type SignInResult =
  | { ok: true; userId: string; organisationId: string; sessionVersion: number }
  | { ok: false; reason: 'no-access' | 'disabled' };

interface UserRow {
  id: string;
  sessionVersion: number;
  disabledAt: string | null;
}

/**
 * Turn a verified LaimonID identity into a Hedgile user with an organisation:
 *  1. the user is found by (issuer, subject), else created;
 *  2. invitations for the email (memberships with no user) are claimed;
 *  3. the configured bootstrap admin, with no membership yet, becomes admin of Hedgile;
 *  4. email, name and last sign-in are updated; the organisation is the first by name.
 * Invitations and the bootstrap admin need a verified email: an unverified address
 * proves nothing about who owns it. Without any membership the answer is `no-access`; a disabled user is refused (`disabled`).
 */
export async function signInWithLaimonId(
  db: Db,
  claims: SignInClaims,
  options: { bootstrapAdminEmail: string | undefined; now: Date }
): Promise<SignInResult> {
  const email = normaliseEmail(claims.email);
  const nowIso = options.now.toISOString();
  const existing = await db.first<UserRow>(
    `SELECT id, session_version AS "sessionVersion", disabled_at AS "disabledAt"
     FROM users WHERE issuer = $1 AND subject = $2`,
    [claims.issuer, claims.subject]
  );
  // A disabled person cannot sign in again until an admin enables them; nothing is written.
  if (existing?.disabledAt) return { ok: false, reason: 'disabled' };
  const userId = existing?.id ?? newId('usr');

  const statements: Statement[] = [];
  if (existing) {
    statements.push(
      sql(
        `UPDATE users SET email = $2, name = $3, last_sign_in_at = $4 WHERE id = $1`,
        userId,
        email,
        claims.name,
        nowIso
      )
    );
  } else {
    statements.push(
      sql(
        `INSERT INTO users (id, issuer, subject, email, name, last_sign_in_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        userId,
        claims.issuer,
        claims.subject,
        email,
        claims.name,
        nowIso
      )
    );
  }

  let claimed = 0;
  if (claims.emailVerified) {
    const invitations = await db.query<{ id: string; organisationId: string }>(
      `SELECT id, organisation_id AS "organisationId" FROM memberships
       WHERE user_id IS NULL AND email = $1`,
      [email]
    );
    for (const invitation of invitations) {
      claimed += 1;
      statements.push(
        sql(
          `UPDATE memberships SET user_id = $1 WHERE id = $2 AND user_id IS NULL`,
          userId,
          invitation.id
        ),
        auditStatement({
          organisationId: invitation.organisationId,
          userId,
          action: 'membership.claimed',
          objectType: 'membership',
          objectId: invitation.id,
          details: { email },
        })
      );
    }
  }

  const bootstrap =
    claims.emailVerified &&
    options.bootstrapAdminEmail !== undefined &&
    options.bootstrapAdminEmail.trim() !== '' &&
    normaliseEmail(options.bootstrapAdminEmail) === email;
  if (bootstrap && claimed === 0) {
    const hasMembership =
      existing !== null &&
      (await db.first<{ id: string }>(`SELECT id FROM memberships WHERE user_id = $1 LIMIT 1`, [
        userId,
      ])) !== null;
    if (!hasMembership) {
      const membershipId = newId('mem');
      statements.push(
        sql(
          `INSERT INTO memberships (id, organisation_id, user_id, email, role, access_source)
           VALUES ($1, $2, $3, $4, 'admin', 'bootstrap')
           ON CONFLICT (organisation_id, email) DO NOTHING`,
          membershipId,
          HEDGILE_ORG_ID,
          userId,
          email
        ),
        auditStatement({
          organisationId: HEDGILE_ORG_ID,
          userId,
          action: 'membership.bootstrap_admin',
          objectType: 'membership',
          objectId: membershipId,
          details: { email },
        })
      );
    }
  }

  await db.batch(statements);

  const chosen = await db.first<{ organisationId: string; sessionVersion: number }>(
    `SELECT m.organisation_id AS "organisationId", u.session_version AS "sessionVersion"
     FROM memberships m
     JOIN organisations o ON o.id = m.organisation_id
     JOIN users u ON u.id = m.user_id
     WHERE m.user_id = $1
     ORDER BY o.name ASC, m.created_at ASC, m.id ASC
     LIMIT 1`,
    [userId]
  );
  if (!chosen) return { ok: false, reason: 'no-access' };

  await audit(db, {
    organisationId: chosen.organisationId,
    userId,
    action: 'user.signed_in',
    objectType: 'user',
    objectId: userId,
    details: { issuer: claims.issuer },
  });
  return {
    ok: true,
    userId,
    organisationId: chosen.organisationId,
    sessionVersion: chosen.sessionVersion,
  };
}
