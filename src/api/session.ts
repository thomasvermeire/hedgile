import { Hono } from 'hono';
import { buildMenu } from '../navigation/menu';
import type { HomeCounts, SessionInfo } from '../navigation/session';
import { getTestMode } from '../posting/test-mode.server.js';
import type { AppEnv } from '../server/types.js';
import { getAppVersion } from '../versioning/version';

const session = new Hono<AppEnv>();

session.get('/', async (c) => {
  const tenant = c.var.tenant;
  const references = await tenant.db.query<{ id: string; name: string }>(
    `SELECT id, name FROM metal_references
      WHERE organisation_id = $1 AND active = TRUE
      ORDER BY metal, name`,
    [tenant.organisationId]
  );
  const body: SessionInfo = {
    user: { id: tenant.userId, email: tenant.email, name: tenant.userName },
    organisation: { id: tenant.organisationId, name: tenant.organisationName },
    role: tenant.role,
    testMode: await getTestMode(tenant),
    version: getAppVersion(),
    menu: buildMenu(
      references.map((r) => ({ id: r.id, name: r.name })),
      tenant.role === 'admin'
    ),
    laimonEnabled: Boolean(c.env.ANTHROPIC_API_KEY),
  };
  return c.json(body);
});

session.get('/home', async (c) => {
  const tenant = c.var.tenant;
  const row = await tenant.db.first<HomeCounts>(
    `SELECT (SELECT COUNT(*) FROM companies WHERE organisation_id = $1)::int AS "companies",
            (SELECT COUNT(*) FROM materials WHERE organisation_id = $1)::int AS "materials"`,
    [tenant.organisationId]
  );
  return c.json(row ?? { companies: 0, materials: 0 });
});

export default session;
