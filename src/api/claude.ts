import { Hono } from 'hono';
import { CONNECTOR_PATH } from '../help/help.js';
import type { AppEnv } from '../server/types.js';

const claude = new Hono<AppEnv>();

/** What the Claude page shows: the connector address and whether this deployment has it switched on. */
export interface ClaudeStatus {
  connectorUrl: string;
  configured: boolean;
}

claude.get('/status', (c) => {
  const body: ClaudeStatus = {
    connectorUrl: `${new URL(c.req.url).origin}${CONNECTOR_PATH}`,
    configured: Boolean(
      c.env.LAIMON_ID_ISSUER?.trim() && c.env.LAIMON_ID_CONNECTOR_CLIENT_ID?.trim()
    ),
  };
  return c.json(body);
});

export default claude;
