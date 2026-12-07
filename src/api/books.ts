import { Hono } from 'hono';
import { z } from 'zod';
import {
  activateMetal,
  addPeriod,
  BooksError,
  getBookMetalView,
  listBookMetals,
  setBaseUnits,
  updatePeriod,
} from '../books/books.server.js';
import { periodInput, unitsInput } from '../books/inputs.js';
import { today } from '../posting/dates.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';

const api = new Hono<AppEnv>();

const activateInput = z.object({ symbol: z.string().trim().min(1, 'Choose a metal') });

/** Run a books write; a broken rule becomes a 400 on the field it names. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BooksError) badRequest(error.field, error.message);
    throw error;
  }
}

/** The organisation's book metals with their periods, today (UTC) and whether the caller is an admin. */
api.get('/', async (c) => {
  const now = c.var.deps.now();
  return c.json({
    metals: await listBookMetals(c.var.tenant, now),
    today: today(now),
    isAdmin: c.var.tenant.role === 'admin',
  });
});

/** Admin only. Body `{ symbol }`: activates a metal from the periodic table. 201 `{ id }`. */
api.post('/activate', async (c) => {
  const { symbol } = await parseJson(c, activateInput);
  const id = await guarded(() => activateMetal(c.var.tenant, symbol, c.var.deps.now()));
  return c.json({ id }, 201);
});

/** Admin only. Body `{ baseUom, baseCurrency }`. */
api.put('/:id/units', async (c) => {
  const input = await parseJson(c, unitsInput);
  if (!(await setBaseUnits(c.var.tenant, c.req.param('id'), input))) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. Body `{ status, validFrom, validTo }`: adds a period to the book metal. 201 `{ ok }`. */
api.post('/:id/periods', async (c) => {
  const draft = await parseJson(c, periodInput);
  const found = await guarded(() =>
    addPeriod(c.var.tenant, c.req.param('id'), draft, c.var.deps.now())
  );
  if (!found) throw notFound();
  return c.json({ ok: true }, 201);
});

/** Admin only. Body `{ status, validFrom, validTo }`: changes a period (the :id is the period id). */
api.put('/periods/:periodId', async (c) => {
  const draft = await parseJson(c, periodInput);
  const found = await guarded(() =>
    updatePeriod(c.var.tenant, c.req.param('periodId'), draft, c.var.deps.now())
  );
  if (!found) throw notFound();
  return c.json({ ok: true });
});

/** One book metal with its periods. */
api.get('/:id', async (c) => {
  const metal = await getBookMetalView(c.var.tenant, c.req.param('id'), c.var.deps.now());
  if (!metal) throw notFound();
  return c.json({ metal });
});

export default api;
