import type { Db } from '../db/client.js';
import { findMembership } from './membership.server.js';
import type { Tenant } from './tenant.js';

interface UserRow {
  email: string;
  name: string | null;
  sessionVersion: number;
  lastSeenAt: string | null;
  disabledAt: string | null;
}

/** A user's last-seen time is refreshed at most this often, so a request does not always write. */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

export type AccessResult =
  { ok: true; tenant: Tenant } | { ok: false; reason: 'unauthenticated' | 'disabled' };

/**
 * The one check that decides who is let in, shared by the browser (`requireTenant`, from the signed
 * session cookie) and the Claude connector (`/mcp`, from the verified LaimonID token). The user and
 * the membership are read from the database every time, so a removed member or a disabled user
 * (`users.disabled_at`) is refused on the very next request. `sessionVersion` is the cookie's
 * version (a bumped `users.session_version` signs older cookies out); the connector has none and
 * passes null. Records the user's last-seen time, at most once every `LAST_SEEN_INTERVAL_MS`.
 */
export async function loadTenant(
  db: Db,
  now: Date,
  who: { userId: string; organisationId: string; sessionVersion: number | null }
): Promise<AccessResult> {
  const [membership, user] = await Promise.all([
    findMembership(db, who.userId, who.organisationId),
    db.first<UserRow>(
      `SELECT email, name, session_version AS "sessionVersion", last_seen_at AS "lastSeenAt", disabled_at AS "disabledAt"
       FROM users WHERE id = $1`,
      [who.userId]
    ),
  ]);
  if (!membership || !user) return { ok: false, reason: 'unauthenticated' };
  if (who.sessionVersion !== null && user.sessionVersion !== who.sessionVersion) {
    return { ok: false, reason: 'unauthenticated' };
  }
  // A disabled person is refused on the very next request; their records stay.
  if (user.disabledAt) return { ok: false, reason: 'disabled' };

  const seen = user.lastSeenAt ? Date.parse(user.lastSeenAt) : Number.NaN;
  if (Number.isNaN(seen) || now.getTime() - seen >= LAST_SEEN_INTERVAL_MS) {
    await db.execute('UPDATE users SET last_seen_at = $2 WHERE id = $1', [
      who.userId,
      now.toISOString(),
    ]);
  }
  return {
    ok: true,
    tenant: {
      db,
      organisationId: membership.organisationId,
      organisationName: membership.organisationName,
      role: membership.role,
      userId: who.userId,
      email: user.email,
      userName: user.name,
      // Request-scoped: what this request could not finish goes back to the person (src/notices).
      notices: [],
    },
  };
}
