import { Hono } from 'hono';
import { getContractChecks } from '../checks/contract-checks.server.js';
import { explainReceipt, laimonAsk } from '../checks/receipt-explain.server.js';
import { checkReceipt } from '../checks/receipt.server.js';
import { threeWayMatch } from '../checks/three-way.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** The checks of a contract (shown on its overview). */
api.get('/contracts/:id', async (c) => {
  const checks = await getContractChecks(c.var.tenant, c.req.param('id'));
  if (!checks) throw notFound();
  return c.json(checks);
});

/** The three-way match of one invoice (contract vs delivery vs invoice), with its deviations. */
api.get('/invoices/:id/three-way', async (c) => {
  const match = await threeWayMatch(c.var.tenant, c.req.param('id'));
  if (!match) throw notFound();
  return c.json(match);
});

/** A goods receipt against its contract: flagged lines carry Hedgile's own explanation. */
api.get('/deliveries/:id/receipt', async (c) => {
  const check = await checkReceipt(c.var.tenant, c.req.param('id'));
  if (!check) throw notFound();
  return c.json(check);
});

/**
 * The same check with Laimon's explanation on every flagged line. Laimon only explains; when it
 * is switched off or cannot answer, the lines keep Hedgile's explanation (`explanationSource`).
 */
api.post('/deliveries/:id/receipt/explain', async (c) => {
  const tenant = c.var.tenant;
  const check = await checkReceipt(tenant, c.req.param('id'));
  if (!check) throw notFound();
  const ask = laimonAsk({ config: c.var.config, fetch: c.var.deps.fetch }, tenant.organisationName);
  return c.json(await explainReceipt(ask, check));
});

export default api;
