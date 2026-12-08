import { createMiddleware } from 'hono/factory';
import { clearSession, readSession } from '../auth/session.js';
import { findMembership } from '../tenancy/membership.server.js';
import type { AppEnv } from './types.js';

interface UserRow {
  email: string;
  name: string | null;
  sessionVersion: number;
  lastSeenAt: string | null;
  disabledAt: string | null;
}

/** A user's last-seen time is refreshed at most this often, so a request does not always write. */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Refuses unauthenticated requests with 401 `{ error: 'unauthenticated' }` and otherwise sets
 * `c.var.tenant`. The user and membership are checked against the database on every request, so
 * a removed member, a disabled user (`users.disabled_at`, answered `{ error: 'disabled' }`) or a bumped
 * `users.session_version` is signed out at once. This is the one place that decides who is let in:
 * every signed-in route, and the Claude connector (MCP) when it exists, must sit behind it so
 * "disabled" and role changes apply to Claude as well as to the browser. It also records the user's
 * last-seen time, at most once every `LAST_SEEN_INTERVAL_MS`.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const session = await readSession(c);
  if (!session) return c.json({ error: 'unauthenticated' }, 401);

  const db = c.var.db;
  const [membership, user] = await Promise.all([
    findMembership(db, session.userId, session.organisationId),
    db.first<UserRow>(
      `SELECT email, name, session_version AS "sessionVersion", last_seen_at AS "lastSeenAt", disabled_at AS "disabledAt"
       FROM users WHERE id = $1`,
      [session.userId]
    ),
  ]);
  if (!membership || !user || user.sessionVersion !== session.sessionVersion) {
    await clearSession(c);
    return c.json({ error: 'unauthenticated' }, 401);
  }
  if (user.disabledAt) {
    // A disabled person is refused on the very next request; their records stay.
    await clearSession(c);
    return c.json({ error: 'disabled' }, 401);
  }

  const now = c.var.deps.now();
  const seen = user.lastSeenAt ? Date.parse(user.lastSeenAt) : Number.NaN;
  if (Number.isNaN(seen) || now.getTime() - seen >= LAST_SEEN_INTERVAL_MS) {
    await db.execute('UPDATE users SET last_seen_at = $2 WHERE id = $1', [
      session.userId,
      now.toISOString(),
    ]);
  }

  c.set('tenant', {
    db,
    organisationId: membership.organisationId,
    organisationName: membership.organisationName,
    role: membership.role,
    userId: session.userId,
    email: user.email,
    userName: user.name,
  });
  await next();
  return undefined;
});
