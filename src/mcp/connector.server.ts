/**
 * Who is calling /mcp: the LaimonID access token claude.ai presents, checked and turned into a
 * Hedgile person. No Hono here. LaimonID is the authorization server; Hedgile only validates bearer
 * tokens (RFC 9728 protected resource), and claims nothing: the person must already have signed in
 * to Hedgile once, and the same membership / disabled checks as the browser apply (`loadTenant`).
 */
import { AccessTokenError, discover, LaimonIdError, verifyAccessToken } from '../auth/laimon-id.js';
import type { ConnectorConfig } from '../config/env.js';
import type { Db } from '../db/client.js';
import { listMembershipsOf } from '../tenancy/membership.server.js';
import type { Principal } from './tools/types.js';

export type ConnectorAuth =
  | { ok: true; principal: Principal }
  | {
      ok: false;
      status: 401 | 403 | 503;
      /** Machine-readable reason, also the `error` of the 401 challenge. */
      error:
        | 'no_token'
        | 'invalid_token'
        | 'not_signed_up'
        | 'no_organisation'
        | 'disabled'
        | 'unavailable';
      message: string;
    };

/** The path of the protected resource metadata (RFC 9728) for the MCP endpoint. */
export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp';

/** The address people (and tokens, as `aud`, per RFC 8707) know the MCP endpoint by. */
export function resourceUrl(origin: string): string {
  return `${origin}/mcp`;
}

/** The `aud` values a connector token may carry: the connector's audience setting and the resource address. */
export function acceptedAudiences(config: ConnectorConfig, origin: string): string[] {
  return [...new Set([config.audience, config.clientId, resourceUrl(origin)])];
}

export function bearerToken(authorization: string | null | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? '');
  return match?.[1] ?? null;
}

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  disabledAt: string | null;
}

export async function authenticateConnector(params: {
  authorization: string | null | undefined;
  config: ConnectorConfig;
  origin: string;
  db: Db;
  fetch: typeof fetch;
  now: Date;
}): Promise<ConnectorAuth> {
  const token = bearerToken(params.authorization);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'no_token',
      message: 'Sign in with LaimonID to use Hedgile.',
    };
  }
  let claims;
  try {
    const discovery = await discover(params.config.issuer, params.fetch, params.now);
    claims = await verifyAccessToken({
      token,
      discovery,
      fetch: params.fetch,
      audiences: acceptedAudiences(params.config, params.origin),
      now: params.now,
    });
  } catch (error) {
    if (error instanceof AccessTokenError) {
      return {
        ok: false,
        status: 401,
        error: 'invalid_token',
        message:
          error.reason === 'expired'
            ? 'The access token has expired. Sign in with LaimonID again.'
            : 'The access token is not valid for Hedgile.',
      };
    }
    if (error instanceof LaimonIdError) {
      return {
        ok: false,
        status: 503,
        error: 'unavailable',
        message: 'LaimonID could not be reached to check the token. Try again shortly.',
      };
    }
    throw error;
  }

  const user = await params.db.first<UserRow>(
    `SELECT id, email, name, disabled_at AS "disabledAt" FROM users WHERE issuer = $1 AND subject = $2`,
    [claims.issuer, claims.subject]
  );
  if (!user) {
    return {
      ok: false,
      status: 403,
      error: 'not_signed_up',
      message:
        'You have not signed in to Hedgile yet. Open Hedgile in your browser and sign in with LaimonID once, then connect again.',
    };
  }
  if (user.disabledAt) {
    return {
      ok: false,
      status: 403,
      error: 'disabled',
      message: 'Your Hedgile access is disabled. Ask an admin of your organisation.',
    };
  }
  const memberships = await listMembershipsOf(params.db, user.id);
  if (memberships.length === 0) {
    return {
      ok: false,
      status: 403,
      error: 'no_organisation',
      message: 'You do not belong to a Hedgile organisation. Ask an admin to invite you.',
    };
  }
  return {
    ok: true,
    principal: { userId: user.id, name: user.name, email: user.email, memberships },
  };
}
