import { Hono } from 'hono';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { notFound } from '../server/http.js';
import { parseJson, parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import { bookBuild, getBuild, listBuilds, previewBuild } from '../strategic/build.server.js';
import { listEligibleLots } from '../strategic/eligible.server.js';
import { eligibleQuery, lotSelection } from '../strategic/strategic.js';

/**
 * Strategic inventory: the eligible lots, the preview with totals and the auditor notice, Laimon's memo draft,
 * and the booking of the build-up. Thin: the rules live in src/strategic.
 */
const api = new Hono<AppEnv>();

/** Purchased lots of a company and metal that are final in quantity and price, cheapest first. */
api.get('/lots', async (c) => {
  const q = parseQuery(c, eligibleQuery);
  return c.json({
    lots: await guardedWrite(() => listEligibleLots(c.var.tenant, q.companyId, q.metal)),
  });
});

/** Totals (kg of metal, USD) and the auditor notice for a selection, before it is confirmed. */
api.post('/preview', async (c) => {
  const selection = await parseJson(c, lotSelection);
  return c.json(await guardedWrite(() => previewBuild(c.var.tenant, selection)));
});

api.get('/builds', async (c) => c.json({ builds: await listBuilds(c.var.tenant) }));

api.get('/builds/:id', async (c) => {
  const build = await getBuild(c.var.tenant, c.req.param('id'));
  if (!build) throw notFound();
  return c.json(build);
});

/** Confirms: books the build-up with its posting date, provenance and audit row. */
api.post('/builds', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => bookBuild(c.var.tenant, body, postingDate));
  return c.json({ id, build: await getBuild(c.var.tenant, id) }, 201);
});

export default api;
