import { Hono } from 'hono';
import { provenanceQuery } from '../provenance/provenance.js';
import { getProvenance } from '../provenance/provenance.server.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** Why a value is what it is: its latest provenance and history. */
api.get('/', async (c) => {
  const parsed = provenanceQuery.safeParse({
    objectType: c.req.query('objectType'),
    objectId: c.req.query('objectId'),
    field: c.req.query('field'),
  });
  if (!parsed.success) {
    const issues: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      issues[String(issue.path[0] ?? 'query')] = issue.message;
    }
    return c.json({ error: 'invalid', issues }, 400);
  }
  const { objectType, objectId, field } = parsed.data;
  const result = await getProvenance(c.var.tenant, objectType, objectId, field);
  if (!result) return c.json({ error: 'not_found' }, 404);
  c.header('Cache-Control', 'private, no-store');
  return c.json(result);
});

export default api;
