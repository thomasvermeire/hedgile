import { Hono } from 'hono';
import { z } from 'zod';
import { listMetalPricingLines } from '../hedging/hedging.server.js';
import { getPricingLineWithLines, listHedgingLineRows } from '../hedging/overview.server.js';
import { PRICE_STATUSES } from '../hedging/views.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const pricingQuery = z.object({
  contract: z.string().min(1).optional(),
  item: z.string().min(1).optional(),
});

/** The metal pricing lines (with their hedging price), optionally of one contract or item. */
api.get('/pricing-lines', async (c) => {
  const q = parseQuery(c, pricingQuery);
  return c.json({
    pricingLines: await listMetalPricingLines(c.var.tenant, {
      ...(q.contract ? { contractId: q.contract } : {}),
      ...(q.item ? { itemId: q.item } : {}),
    }),
  });
});

api.get('/pricing-lines/:id', async (c) => {
  const found = await getPricingLineWithLines(c.var.tenant, c.req.param('id'));
  if (!found) throw notFound();
  return c.json(found);
});

const linesQuery = z.object({
  metal: z.string().min(1).optional(),
  qp: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  contract: z.string().min(1).optional(),
  pricingLine: z.string().min(1).optional(),
  status: z.enum(PRICE_STATUSES).optional(),
  backtrading: z.enum(['yes', 'no']).optional(),
});

/** Every hedging line with its totals and the filter options; the query uses the page's own names. */
api.get('/lines', async (c) => {
  const q = parseQuery(c, linesQuery);
  return c.json(
    await listHedgingLineRows(c.var.tenant, {
      ...(q.metal ? { metal: q.metal } : {}),
      ...(q.qp ? { qp: q.qp } : {}),
      ...(q.contract ? { contractId: q.contract } : {}),
      ...(q.pricingLine ? { pricingLineId: q.pricingLine } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.backtrading ? { backtrading: q.backtrading === 'yes' } : {}),
    })
  );
});

export default api;
