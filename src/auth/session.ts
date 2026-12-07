import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../server/types.js';

/**
 * Signed cookies (HMAC-SHA256 over Web Crypto). The signed payload carries its
 * own expiry, so a stolen or replayed cookie stops working on time even if the
 * browser keeps it.
 */
export const SESSION_COOKIE = 'hedgile_session';
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface SessionData {
  userId: string;
  organisationId: string;
  sessionVersion: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlEncode(bytes: Uint8Array): string {
  return toBase64Url(bytes);
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
}

async function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

/** Constant-time comparison of two byte arrays of any length. */
function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Constant-time string comparison (for state, nonce and similar secrets). */
export function constantTimeEqual(a: string, b: string): boolean {
  return bytesEqual(encoder.encode(a), encoder.encode(b));
}

/**
 * Sign any JSON payload with an expiry: `base64url(json).base64url(hmac)`.
 * @param ttlSeconds how long the value stays valid from `now`
 */
export async function signPayload(
  secret: string,
  payload: Record<string, unknown>,
  ttlSeconds: number,
  now: Date = new Date()
): Promise<string> {
  const body = toBase64Url(
    encoder.encode(
      JSON.stringify({ ...payload, exp: Math.floor(now.getTime() / 1000) + ttlSeconds })
    )
  );
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(mac))}`;
}

/** The payload of a value made by `signPayload`, or null when forged, malformed or expired. */
export async function verifyPayload(
  secret: string,
  value: string | undefined,
  now: Date = new Date()
): Promise<Record<string, unknown> | null> {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 2) return null;
  const [body, mac] = parts as [string, string];
  const macBytes = fromBase64Url(mac);
  if (!macBytes) return null;
  const expected = new Uint8Array(
    await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(body))
  );
  if (!bytesEqual(expected, macBytes)) return null;
  const bodyBytes = fromBase64Url(body);
  if (!bodyBytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bodyBytes));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.exp !== 'number' || record.exp * 1000 <= now.getTime()) return null;
  return record;
}

export async function signSession(
  secret: string,
  data: SessionData,
  now: Date = new Date()
): Promise<string> {
  return signPayload(
    secret,
    {
      userId: data.userId,
      organisationId: data.organisationId,
      sessionVersion: data.sessionVersion,
    },
    SESSION_MAX_AGE_SECONDS,
    now
  );
}

export async function verifySession(
  secret: string,
  value: string | undefined,
  now: Date = new Date()
): Promise<SessionData | null> {
  const payload = await verifyPayload(secret, value, now);
  if (!payload) return null;
  const { userId, organisationId, sessionVersion } = payload;
  if (
    typeof userId !== 'string' ||
    typeof organisationId !== 'string' ||
    typeof sessionVersion !== 'number' ||
    !Number.isInteger(sessionVersion)
  ) {
    return null;
  }
  return { userId, organisationId, sessionVersion };
}

/** Cookie attributes shared by every cookie this app sets. */
export function cookieOptions(c: Context<AppEnv>, maxAge: number, path = '/') {
  return {
    httpOnly: true,
    sameSite: 'Lax' as const,
    path,
    secure: c.var.config.APP_ENV === 'production',
    maxAge,
  };
}

export async function readSession(c: Context<AppEnv>): Promise<SessionData | null> {
  return verifySession(c.var.config.SESSION_SECRET, getCookie(c, SESSION_COOKIE), c.var.deps.now());
}

export async function writeSession(c: Context<AppEnv>, data: SessionData): Promise<void> {
  const value = await signSession(c.var.config.SESSION_SECRET, data, c.var.deps.now());
  setCookie(c, SESSION_COOKIE, value, cookieOptions(c, SESSION_MAX_AGE_SECONDS));
}

export function clearSession(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: c.var.config.APP_ENV === 'production' });
}

/**
 * A post-sign-in destination, only if it is a path on this site ("/x?y=1").
 * Anything else (other origins, protocol-relative, backslashes) becomes "/".
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return '/';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/';
  try {
    const base = 'https://hedgile.invalid';
    const url = new URL(value, base);
    if (url.origin !== base) return '/';
    if (url.pathname.startsWith('/auth/')) return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}
