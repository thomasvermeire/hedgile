import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { laimonIdConfig } from '../config/env.js';
import type { AppEnv } from '../server/types.js';
import { signInWithLaimonId } from '../tenancy/sign-in.server.js';
import {
  buildAuthorizationUrl,
  discover,
  endSessionUrl,
  exchangeCode,
  newAuthorizationRequest,
  verifyIdToken,
} from './laimon-id.js';
import {
  clearSession,
  constantTimeEqual,
  cookieOptions,
  safeReturnTo,
  signPayload,
  verifyPayload,
  writeSession,
} from './session.js';

/**
 * Holds state, PKCE verifier, nonce and returnTo between /auth/login and /auth/callback.
 * One cookie per sign-in attempt, named after its state, so attempts started at the same time
 * (two tabs, or several API calls answered 401 at once) do not overwrite each other.
 */
export const OIDC_COOKIE = 'hedgile_oidc';
export const oidcCookieName = (state: string): string => `${OIDC_COOKIE}_${state}`;
const OIDC_COOKIE_SECONDS = 10 * 60;

const oidcCookieSchema = z.object({
  state: z.string().min(1),
  verifier: z.string().min(1),
  nonce: z.string().min(1),
  returnTo: z.string(),
});

const notConfiguredPage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign-in is not configured yet · Hedgile</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem;">
<h1>Sign-in is not configured yet</h1>
<p>Hedgile signs in with LaimonID, and its settings (LAIMON_ID_ISSUER and LAIMON_ID_CLIENT_ID) have not been added to this environment.
Ask the person who runs Hedgile to add them.</p>
</body></html>`;

const auth = new Hono<AppEnv>();

auth.get('/login', async (c) => {
  const laimonId = laimonIdConfig(c.var.config);
  if (!laimonId) return c.html(notConfiguredPage, 503);
  const returnTo = safeReturnTo(c.req.query('returnTo'));
  try {
    const discovery = await discover(laimonId.issuer, c.var.deps.fetch, c.var.deps.now());
    const request = newAuthorizationRequest();
    const location = await buildAuthorizationUrl({
      discovery,
      clientId: laimonId.clientId,
      redirectUri: new URL('/auth/callback', c.req.url).toString(),
      ...request,
    });
    const cookie = await signPayload(
      c.var.config.SESSION_SECRET,
      { state: request.state, verifier: request.codeVerifier, nonce: request.nonce, returnTo },
      OIDC_COOKIE_SECONDS,
      c.var.deps.now()
    );
    setCookie(
      c,
      oidcCookieName(request.state),
      cookie,
      cookieOptions(c, OIDC_COOKIE_SECONDS, '/auth')
    );
    return c.redirect(location, 302);
  } catch (error) {
    c.var.logger.error('LaimonID sign-in could not start', { error: String(error) });
    return c.redirect('/auth/signed-out?reason=error', 302);
  }
});

auth.get('/callback', async (c) => {
  const laimonId = laimonIdConfig(c.var.config);
  if (!laimonId) return c.html(notConfiguredPage, 503);
  const { logger } = c.var;
  const returnedState = c.req.query('state');
  const cookieName =
    returnedState && /^[A-Za-z0-9_-]+$/.test(returnedState) ? oidcCookieName(returnedState) : null;
  const fail = (reason: string, context: Record<string, unknown> = {}) => {
    logger.warn('LaimonID sign-in failed', { reason, ...context });
    if (cookieName) deleteCookie(c, cookieName, { path: '/auth' });
    return c.redirect('/auth/signed-out?reason=error', 302);
  };

  const providerError = c.req.query('error');
  if (providerError) return fail('provider error', { error: providerError });
  if (!cookieName) return fail('missing code or state');
  const stored = oidcCookieSchema.safeParse(
    await verifyPayload(c.var.config.SESSION_SECRET, getCookie(c, cookieName), c.var.deps.now())
  );
  if (!stored.success) return fail('missing or expired sign-in cookie');
  const { state, verifier, nonce, returnTo } = stored.data;

  const code = c.req.query('code');
  if (!code) return fail('missing code or state');
  if (!returnedState || !constantTimeEqual(returnedState, state)) return fail('state mismatch');

  try {
    const now = c.var.deps.now();
    const fetchFn = c.var.deps.fetch;
    const discovery = await discover(laimonId.issuer, fetchFn, now);
    const idToken = await exchangeCode({
      discovery,
      fetch: fetchFn,
      clientId: laimonId.clientId,
      redirectUri: new URL('/auth/callback', c.req.url).toString(),
      code,
      codeVerifier: verifier,
    });
    const claims = await verifyIdToken({
      idToken,
      discovery,
      fetch: fetchFn,
      client: laimonId,
      nonce,
      now,
    });
    const result = await signInWithLaimonId(c.var.db, claims, {
      bootstrapAdminEmail: c.var.config.BOOTSTRAP_ADMIN_EMAIL,
      now,
    });
    deleteCookie(c, cookieName, { path: '/auth' });
    if (!result.ok) {
      logger.info(`LaimonID sign-in refused: ${result.reason}`, { subject: claims.subject });
      return c.redirect(`/auth/signed-out?reason=${result.reason}`, 302);
    }
    await writeSession(c, {
      userId: result.userId,
      organisationId: result.organisationId,
      sessionVersion: result.sessionVersion,
    });
    return c.redirect(safeReturnTo(returnTo), 302);
  } catch (error) {
    return fail('exception', { error: String(error) });
  }
});

auth.post('/logout', async (c) => {
  clearSession(c);
  const fallback = { redirectTo: '/auth/signed-out' };
  const laimonId = laimonIdConfig(c.var.config);
  if (!laimonId) return c.json(fallback);
  try {
    const discovery = await discover(laimonId.issuer, c.var.deps.fetch, c.var.deps.now());
    const redirectTo = endSessionUrl({
      discovery,
      clientId: laimonId.clientId,
      postLogoutRedirectUri: new URL('/auth/signed-out', c.req.url).toString(),
    });
    return c.json({ redirectTo: redirectTo ?? fallback.redirectTo });
  } catch (error) {
    c.var.logger.warn('LaimonID end-session lookup failed', { error: String(error) });
    return c.json(fallback);
  }
});

export default auth;
