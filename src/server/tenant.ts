import { createMiddleware } from 'hono/factory';
import { clearSession, readSession } from '../auth/session.js';
import { findMembership } from '../tenancy/membership.server.js';
import type { AppEnv } from './types.js';

interface UserRow {
  email: string;
  name: string | null;
  sessionVersion: number;
}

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
      'SELECT email, name, session_version AS "sessionVersion" FROM users WHERE id = $1',
      [session.userId]
    ),
  ]);
  if (!membership || !user || user.sessionVersion !== session.sessionVersion) {
    await clearSession(c);
    return c.json({ error: 'unauthenticated' }, 401);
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
