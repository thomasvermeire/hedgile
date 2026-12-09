import { Hono } from 'hono';
import { guardedWrite } from '../deliveries/api-support.js';
import { listPartners } from '../partners/partners.server.js';
import {
  readingRuleInput,
  readingRulePatch,
  ruleKinds,
  type ReadingRuleInput,
} from '../reading-rules/rules.js';
import {
  addReadingRule,
  listReadingRules,
  updateReadingRule,
} from '../reading-rules/rules.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';
import { requireAdmin } from '../tenancy/tenant.js';

const api = new Hono<AppEnv>();

/** Every rule of the organisation (members read them), the kinds and vendors to choose from. */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  const [rules, vendors] = await Promise.all([
    listReadingRules(tenant),
    listPartners(tenant, { role: 'vendor' }),
  ]);
  return c.json({
    rules,
    kinds: ruleKinds,
    vendors: vendors.map((v) => ({ id: v.id, name: v.name })),
    isAdmin: tenant.role === 'admin',
  });
});

/** Admin only: add a rule from Settings (members add rules from a draft, see /api/laimon). */
api.post('/', async (c) => {
  requireAdmin(c.var.tenant);
  const body = await parseJson(c, readingRuleInput);
  // Settings adds a rule of its own: the draft source belongs to the draft page.
  const input: ReadingRuleInput = { ...body, sourceDraftId: null };
  const rule = await guardedWrite(() => addReadingRule(c.var.tenant, input));
  return c.json({ rule }, 201);
});

/** Admin only: edit the wording, example or vendor of a rule, or turn it on or off. */
api.put('/:id', async (c) => {
  requireAdmin(c.var.tenant);
  const patch = await parseJson(c, readingRulePatch);
  const rule = await guardedWrite(() => updateReadingRule(c.var.tenant, c.req.param('id'), patch));
  if (!rule) notFound();
  return c.json({ rule });
});

export default api;
