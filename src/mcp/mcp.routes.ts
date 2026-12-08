import { Hono, type Context } from 'hono';
import { connectorConfig } from '../config/env.js';
import type { AppEnv } from '../server/types.js';
import {
  authenticateConnector,
  RESOURCE_METADATA_PATH,
  resourceUrl,
  type ConnectorAuth,
} from './connector.server.js';
import { handleBody, parseErrorResponse } from './protocol.server.js';

/**
 * The Claude connector: a remote MCP server at POST /mcp (streamable HTTP, stateless, JSON answers)
 * and the OAuth discovery documents claude.ai needs (RFC 9728). LaimonID is the authorization server;
 * this only checks the bearer token it issued and runs each call as that person.
 */
const mcp = new Hono<AppEnv>();

const NOT_CONFIGURED = 'The Claude connector is not configured';

function originOf(c: Context<AppEnv>): string {
  return new URL(c.req.url).origin;
}

/** The 401 that makes claude.ai (re)run the LaimonID sign-in: it points at the resource metadata. */
function challenge(origin: string, error?: 'invalid_token', description?: string): string {
  const parts = [`resource_metadata="${origin}${RESOURCE_METADATA_PATH}"`];
  if (error) parts.push(`error="${error}"`);
  if (description) parts.push(`error_description="${description.replace(/"/g, "'")}"`);
  return `Bearer ${parts.join(', ')}`;
}

function refuse(c: Context<AppEnv>, auth: Extract<ConnectorAuth, { ok: false }>): Response {
  const origin = originOf(c);
  if (auth.status === 401) {
    return c.json({ error: auth.error, message: auth.message }, 401, {
      'WWW-Authenticate':
        auth.error === 'invalid_token'
          ? challenge(origin, 'invalid_token', auth.message)
          : challenge(origin),
    });
  }
  return c.json({ error: auth.error, message: auth.message }, auth.status);
}

/** What the connector tells a client about itself (RFC 9728): which authorization server to use. */
function resourceMetadata(c: Context<AppEnv>): Response {
  const config = connectorConfig(c.var.config);
  if (!config) return c.json({ error: 'not_configured', message: NOT_CONFIGURED }, 503);
  return c.json({
    resource: resourceUrl(originOf(c)),
    authorization_servers: [config.issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid', 'profile', 'email'],
  });
}

export const wellKnown = new Hono<AppEnv>();
wellKnown.get('/oauth-protected-resource', resourceMetadata);
wellKnown.get('/oauth-protected-resource/mcp', resourceMetadata);

mcp.get('/', (c) => c.json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' }));

mcp.post('/', async (c) => {
  const config = connectorConfig(c.var.config);
  if (!config) return c.json({ error: 'not_configured', message: NOT_CONFIGURED }, 503);

  const origin = originOf(c);
  const deps = c.var.deps;
  const auth = await authenticateConnector({
    authorization: c.req.header('Authorization'),
    config,
    origin,
    db: c.var.db,
    fetch: deps.fetch,
    now: deps.now(),
  });
  if (!auth.ok) {
    c.var.logger.warn('Claude connector request refused', {
      status: auth.status,
      error: auth.error,
      ...auth.detail,
    });
    return refuse(c, auth);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(parseErrorResponse(), 400);
  }

  const answer = await handleBody(
    {
      principal: auth.principal,
      baseUrl: origin,
      db: c.var.db,
      now: deps.now,
      logger: c.var.logger,
      bucket: c.env.ATTACHMENTS,
      runInBackground: async (task) => {
        const guarded = () =>
          task().then(
            () => undefined,
            () => undefined
          );
        if (deps.runInBackground) {
          deps.runInBackground(guarded);
          return;
        }
        try {
          c.executionCtx.waitUntil(guarded());
        } catch {
          await guarded();
        }
      },
    },
    body
  );
  if (answer === null) return c.body(null, 202);
  return c.json(answer);
});

export default mcp;
