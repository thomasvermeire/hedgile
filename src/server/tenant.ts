import { createMiddleware } from 'hono/factory';
import { clearSession, readSession } from '../auth/session.js';
import { findMembership } from '../tenancy/membership.server.js';
import type { AppEnv } from './types.js';

interface UserRow {
  email: string;
  name: string | null;
  sessionVersion: number;
  lastSeenAt: string | null;
}

/** A user's last-seen time is refreshed at most this often, so a request does not always write. */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Refuses unauthenticated requests with 401 `{ error: 'unauthenticated' }` and otherwise sets
 * `c.var.tenant`. The user and membership are checked against the database on every request, so
 * a removed member (or a bumped `users.session_version`) is signed out at once.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const session = await readSession(c);
  if (!session) return c.json({ error: 'unauthenticated' }, 401);

  const db = c.var.db;
  const [membership, user] = await Promise.all([
    findMembership(db, session.userId, session.organisationId),
    db.first<UserRow>(
      `SELECT email, name, session_version AS "sessionVersion", last_seen_at AS "lastSeenAt"
       FROM users WHERE id = $1`,
      [session.userId]
    ),
  ]);
  if (!membership || !user || user.sessionVersion !== session.sessionVersion) {
    await clearSession(c);
    return c.json({ error: 'unauthenticated' }, 401);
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
