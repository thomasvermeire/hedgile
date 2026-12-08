/**
 * LaimonID (OpenID Connect) client: authorization code + PKCE, public client.
 * Pure of globals: `fetch` and the clock are passed in, so tests use a fake provider.
 */
import {
  createLocalJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
} from 'jose';
import { z } from 'zod';
import { base64UrlEncode } from './session.js';

export class LaimonIdError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LaimonIdError';
  }
}

const discoverySchema = z.object({
  issuer: z.string(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  jwks_uri: z.url(),
  end_session_endpoint: z.url().optional(),
});
export type Discovery = z.infer<typeof discoverySchema>;

const jwksSchema = z.object({ keys: z.array(z.record(z.string(), z.unknown())) });
const tokenResponseSchema = z.object({ id_token: z.string().min(1) });

export interface OidcClient {
  issuer: string;
  clientId: string;
  /** Expected `aud` of the id token; defaults to the client id. */
  audience?: string;
}

export interface Claims {
  issuer: string;
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

const DISCOVERY_TTL_MS = 60 * 60_000;
const JWKS_TTL_MS = 10 * 60_000;
const CLOCK_TOLERANCE_SECONDS = 60;

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}
const discoveryCache = new Map<string, CacheEntry<Discovery>>();
const jwksCache = new Map<string, CacheEntry<ReturnType<typeof createLocalJWKSet>>>();

/** Forget cached discovery documents and key sets (tests). */
export function resetLaimonIdCache(): void {
  discoveryCache.clear();
  jwksCache.clear();
}

function trimSlash(issuer: string): string {
  return issuer.replace(/\/+$/, '');
}

async function getJson(fetchFn: typeof fetch, url: string, what: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, { headers: { Accept: 'application/json' } });
  } catch (error) {
    throw new LaimonIdError(`Could not reach LaimonID for ${what}: ${String(error)}`);
  }
  if (!response.ok) throw new LaimonIdError(`LaimonID ${what} answered ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new LaimonIdError(`LaimonID ${what} was not JSON`);
  }
}

/** The provider's discovery document, cached per issuer for an hour. */
export async function discover(
  issuer: string,
  fetchFn: typeof fetch,
  now: Date = new Date()
): Promise<Discovery> {
  const key = trimSlash(issuer);
  const cached = discoveryCache.get(key);
  if (cached && now.getTime() - cached.fetchedAt < DISCOVERY_TTL_MS) return cached.value;
  const body = await getJson(fetchFn, `${key}/.well-known/openid-configuration`, 'discovery');
  const parsed = discoverySchema.safeParse(body);
  if (!parsed.success) throw new LaimonIdError('LaimonID discovery document is incomplete');
  if (trimSlash(parsed.data.issuer) !== key) {
    throw new LaimonIdError('LaimonID discovery issuer does not match the configured issuer');
  }
  discoveryCache.set(key, { value: parsed.data, fetchedAt: now.getTime() });
  return parsed.data;
}

async function getKeys(
  discovery: Discovery,
  fetchFn: typeof fetch,
  now: Date,
  force: boolean
): Promise<ReturnType<typeof createLocalJWKSet>> {
  const key = trimSlash(discovery.issuer);
  const cached = jwksCache.get(key);
  if (!force && cached && now.getTime() - cached.fetchedAt < JWKS_TTL_MS) return cached.value;
  const body = await getJson(fetchFn, discovery.jwks_uri, 'key set');
  const parsed = jwksSchema.safeParse(body);
  if (!parsed.success) throw new LaimonIdError('LaimonID key set is invalid');
  const keys = createLocalJWKSet(parsed.data as JSONWebKeySet);
  jwksCache.set(key, { value: keys, fetchedAt: now.getTime() });
  return keys;
}

/** 32 random bytes as base64url (43 characters). */
export function randomToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

export interface AuthorizationRequest {
  state: string;
  nonce: string;
  codeVerifier: string;
}

/** Fresh state, nonce and PKCE verifier for one sign-in attempt. */
export function newAuthorizationRequest(): AuthorizationRequest {
  return { state: randomToken(), nonce: randomToken(), codeVerifier: randomToken() };
}

export async function buildAuthorizationUrl(params: {
  discovery: Discovery;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}): Promise<string> {
  const url = new URL(params.discovery.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  url.searchParams.set('code_challenge', await pkceChallenge(params.codeVerifier));
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

/** Trade the authorization code for the id token (public client: no secret, PKCE verifier instead). */
export async function exchangeCode(params: {
  discovery: Discovery;
  fetch: typeof fetch;
  clientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
}): Promise<string> {
  let response: Response;
  try {
    response = await params.fetch(params.discovery.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: params.redirectUri,
        client_id: params.clientId,
        code_verifier: params.codeVerifier,
      }).toString(),
    });
  } catch (error) {
    throw new LaimonIdError(`Could not reach the LaimonID token endpoint: ${String(error)}`);
  }
  if (!response.ok) {
    let detail = '';
    try {
      const body: unknown = await response.json();
      const parsed = z.object({ error: z.string() }).safeParse(body);
      if (parsed.success) detail = `: ${parsed.data.error}`;
    } catch {
      // no readable error body
    }
    throw new LaimonIdError(`LaimonID token endpoint answered ${response.status}${detail}`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new LaimonIdError('LaimonID token response was not JSON');
  }
  const parsed = tokenResponseSchema.safeParse(body);
  if (!parsed.success) throw new LaimonIdError('LaimonID token response has no id_token');
  return parsed.data.id_token;
}

interface VerifyOptions {
  issuer: string;
  audience: string | string[];
  clockTolerance: number;
  currentDate: Date;
}

/** Verify a signed token against the provider's keys, fetching them again once when the key id is unknown (rotation). */
async function verifySigned(
  token: string,
  discovery: Discovery,
  fetchFn: typeof fetch,
  now: Date,
  options: VerifyOptions
): Promise<JWTPayload> {
  try {
    return (await jwtVerify(token, await getKeys(discovery, fetchFn, now, false), options)).payload;
  } catch (error) {
    if (!(error instanceof joseErrors.JWKSNoMatchingKey)) throw error;
    return (await jwtVerify(token, await getKeys(discovery, fetchFn, now, true), options)).payload;
  }
}

/**
 * Check the id token's signature (provider keys), issuer, audience, expiry and nonce,
 * and return the identity. Tokens without an email are refused.
 */
export async function verifyIdToken(params: {
  idToken: string;
  discovery: Discovery;
  fetch: typeof fetch;
  client: OidcClient;
  nonce: string;
  now: Date;
}): Promise<Claims> {
  let payload: JWTPayload;
  try {
    payload = await verifySigned(params.idToken, params.discovery, params.fetch, params.now, {
      issuer: params.discovery.issuer,
      audience: params.client.audience ?? params.client.clientId,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      currentDate: params.now,
    });
  } catch (error) {
    if (error instanceof LaimonIdError) throw error;
    throw new LaimonIdError(
      `Invalid id token: ${error instanceof Error ? error.message : 'unknown'}`
    );
  }
  if (typeof payload.nonce !== 'string' || payload.nonce !== params.nonce) {
    throw new LaimonIdError('Invalid id token: nonce does not match');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new LaimonIdError('Invalid id token: no subject');
  }
  if (typeof payload.email !== 'string' || !payload.email.trim()) {
    throw new LaimonIdError('Invalid id token: no email');
  }
  const verified = payload.email_verified;
  return {
    issuer: params.discovery.issuer,
    subject: payload.sub,
    email: payload.email,
    emailVerified: verified === true || verified === 'true',
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
  };
}

/** Where to send the browser to end the LaimonID session too, or null if the provider has none. */
export function endSessionUrl(params: {
  discovery: Discovery;
  clientId: string;
  postLogoutRedirectUri: string;
}): string | null {
  if (!params.discovery.end_session_endpoint) return null;
  const url = new URL(params.discovery.end_session_endpoint);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('post_logout_redirect_uri', params.postLogoutRedirectUri);
  return url.toString();
}

/** Why a bearer token was refused: `expired` is the one a client can fix by refreshing or signing in again. */
export class AccessTokenError extends LaimonIdError {
  constructor(
    message: string,
    public readonly reason: 'expired' | 'invalid'
  ) {
    super(message);
    this.name = 'AccessTokenError';
  }
}

export interface AccessTokenClaims {
  issuer: string;
  subject: string;
  email: string | null;
  name: string | null;
  /** Seconds since the epoch. */
  expiresAt: number;
}

/**
 * Check an access token LaimonID issued to a client (the Claude connector): signature (provider
 * keys), issuer, expiry / not-before and that `aud` is one of `audiences`. Tokens are JWTs; an
 * opaque token is refused as invalid (token introspection would be added here as a fallback).
 * @throws AccessTokenError, with reason `expired` for an expired token
 */
export async function verifyAccessToken(params: {
  token: string;
  discovery: Discovery;
  fetch: typeof fetch;
  audiences: string[];
  now: Date;
}): Promise<AccessTokenClaims> {
  if (params.token.split('.').length !== 3) {
    throw new AccessTokenError('The access token is not a JWT', 'invalid');
  }
  let payload: JWTPayload;
  try {
    payload = await verifySigned(params.token, params.discovery, params.fetch, params.now, {
      issuer: params.discovery.issuer,
      audience: params.audiences,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      currentDate: params.now,
    });
  } catch (error) {
    if (error instanceof LaimonIdError) throw error;
    if (error instanceof joseErrors.JWTExpired) {
      throw new AccessTokenError('The access token has expired', 'expired');
    }
    throw new AccessTokenError(
      `Invalid access token: ${error instanceof Error ? error.message : 'unknown'}`,
      'invalid'
    );
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new AccessTokenError('Invalid access token: no subject', 'invalid');
  }
  if (typeof payload.exp !== 'number') {
    throw new AccessTokenError('Invalid access token: no expiry', 'invalid');
  }
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : null;
  return {
    issuer: params.discovery.issuer,
    subject: payload.sub,
    email: text(payload.email),
    name: text(payload.name),
    expiresAt: payload.exp,
  };
}
