import { Hono } from 'hono';
import { z } from 'zod';
import { directionSchema } from '../contracts/contracts.js';
import { guardedWrite, postingDateOf, readBody } from '../deliveries/api-support.js';
import { invoiceKinds } from '../invoices/invoices.js';
import { createInvoice, getInvoice, listInvoices } from '../invoices/invoices.server.js';
import { getInvoiceReconciliation, listPurchaseInvoiceRows } from '../invoices/reconcile.server.js';
import { notFound } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  contractId: z.string().min(1).optional(),
  deliveryId: z.string().min(1).optional(),
  kind: z.enum(invoiceKinds).optional(),
  direction: directionSchema.optional(),
});

api.get('/', async (c) => {
  const q = parseQuery(c, listQuery);
  return c.json({
    invoices: await listInvoices(c.var.tenant, {
      ...(q.contractId ? { contractId: q.contractId } : {}),
      ...(q.deliveryId ? { deliveryId: q.deliveryId } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.direction ? { direction: q.direction } : {}),
    }),
  });
});

/** Purchasing > Invoices: every purchase invoice with the status of its three-way match. */
api.get('/purchasing', async (c) =>
  c.json({ invoices: await listPurchaseInvoiceRows(c.var.tenant) })
);

/** One purchase invoice with its three-way match and, for a final invoice, its settlement. */
api.get('/:id/reconciliation', async (c) => {
  const rec = await getInvoiceReconciliation(c.var.tenant, c.req.param('id'));
  if (!rec) throw notFound();
  return c.json(rec);
});

api.get('/:id', async (c) => {
  const invoice = await getInvoice(c.var.tenant, c.req.param('id'));
  if (!invoice) throw notFound();
  return c.json(invoice);
});

api.post('/', async (c) => {
  const body = await readBody(c);
  const postingDate = await postingDateOf(c.var.tenant, body);
  const id = await guardedWrite(() => createInvoice(c.var.tenant, body, postingDate));
  return c.json({ id }, 201);
});

export default api;
