import { createMiddleware } from 'hono/factory';
import { clearSession, readSession } from '../auth/session.js';
import { LAST_SEEN_INTERVAL_MS, loadTenant } from '../tenancy/access-check.server.js';
import { encodeNotices, NOTICES_HEADER } from '../notices/notices.js';
import type { AppEnv } from './types.js';

export { LAST_SEEN_INTERVAL_MS };

/**
 * Refuses unauthenticated requests with 401 `{ error: 'unauthenticated' }` and otherwise sets
 * `c.var.tenant`. The user and membership are checked against the database on every request, so
 * a removed member, a disabled user (`users.disabled_at`, answered `{ error: 'disabled' }`) or a bumped
 * `users.session_version` is signed out at once. This is the one place that decides who is let in:
 * every signed-in route, and the Claude connector (`/mcp`, which uses the same `loadTenant`), so
 * "disabled" and role changes apply to Claude as well as to the browser. It also records the user's
 * last-seen time, at most once every `LAST_SEEN_INTERVAL_MS`.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const session = await readSession(c);
  if (!session) return c.json({ error: 'unauthenticated' }, 401);

  const access = await loadTenant(c.var.db, c.var.deps.now(), session);
  if (!access.ok) {
    await clearSession(c);
    return c.json({ error: access.reason }, 401);
  }
  c.set('tenant', access.tenant);
  await next();
  // What the request could not finish although it answered (src/notices) goes back with the answer.
  const notices = access.tenant.notices ?? [];
  if (notices.length > 0) {
    const value = encodeNotices(notices);
    try {
      c.res.headers.set(NOTICES_HEADER, value);
    } catch {
      // Headers of some responses are immutable: copy the response with the header added.
      const res = new Response(c.res.body, c.res);
      res.headers.set(NOTICES_HEADER, value);
      c.res = res;
    }
  }
  return undefined;
});
