import { Hono } from 'hono';
import { z } from 'zod';
import {
  ContractInputError,
  createContract,
  getContract,
  listContractItems,
  listContracts,
  listPricingLines,
  updateContract,
} from '../contracts/contracts.server.js';
import { getContractTotals } from '../deliveries/deliveries.server.js';
import { directionSchema } from '../contracts/contracts.js';
import { listActiveReferences } from '../master-data/references.server.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema } from '../posting/dates.js';
import { badRequest, notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({ direction: directionSchema.optional() });

async function readBody(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/** Run a contract write; a partner, material or reference that is not the organisation's is a 400. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ContractInputError) badRequest(error.field, error.message);
    throw error;
  }
}

api.get('/', async (c) => {
  const { direction } = parseQuery(c, listQuery);
  return c.json({ contracts: await listContracts(c.var.tenant, direction ? { direction } : {}) });
});

/** The metal references a pricing condition can use (the active ones). */
api.get('/references', async (c) =>
  c.json({ references: await listActiveReferences(c.var.tenant) })
);

api.get('/:id', async (c) => {
  const contract = await getContract(c.var.tenant, c.req.param('id'));
  if (!contract) throw notFound();
  return c.json(contract);
});

/** The items of the contract with quality lines and pricing conditions (what hedging reads). */
api.get('/:id/items', async (c) => {
  if (!(await getContract(c.var.tenant, c.req.param('id')))) throw notFound();
  return c.json({ items: await listContractItems(c.var.tenant, c.req.param('id')) });
});

api.get('/:id/pricing-lines', async (c) => {
  if (!(await getContract(c.var.tenant, c.req.param('id')))) throw notFound();
  return c.json({ pricingLines: await listPricingLines(c.var.tenant, c.req.param('id')) });
});

/** What all lots of the contract add up to (weights and metal content, kg). */
api.get('/:id/totals', async (c) => {
  if (!(await getContract(c.var.tenant, c.req.param('id')))) throw notFound();
  return c.json(await getContractTotals(c.var.tenant, c.req.param('id')));
});

api.post('/', async (c) => {
  const tenant = c.var.tenant;
  const body = await readBody(c);
  const { postingDate } = z
    .object({ postingDate: postingDateSchema({ testMode: await getTestMode(tenant) }) })
    .parse(body ?? {});
  const id = await guarded(() => createContract(tenant, body, postingDate));
  return c.json({ id }, 201);
});

api.put('/:id', async (c) => {
  const body = await readBody(c);
  const saved = await guarded(() => updateContract(c.var.tenant, c.req.param('id'), body));
  if (!saved) throw notFound();
  return c.json({ id: c.req.param('id') });
});

export default api;
