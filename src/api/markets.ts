import { Hono } from 'hono';
import {
  addReference,
  createMetal,
  deleteMetal,
  DuplicateError,
  getMetalReference,
  listMetals,
  MetalInUseError,
  renameMetal,
  updateReference,
} from '../markets/markets.server.js';
import { metalInput, metalRenameInput, referenceInput } from '../markets/markets.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';

const api = new Hono<AppEnv>();

/** Run a markets write; a duplicate or a metal in use becomes a 400 on the field the form shows. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof DuplicateError) badRequest(error.field, error.message);
    if (error instanceof MetalInUseError) badRequest('delete', error.message);
    throw error;
  }
}

/** Every metal (book metals first) with its references, and whether the caller is an admin. */
api.get('/', async (c) => {
  return c.json({
    metals: await listMetals(c.var.tenant),
    isAdmin: c.var.tenant.role === 'admin',
  });
});

/** Admin only. Body `{ symbol, name }`: a new market-only metal. 201 `{ id }`. */
api.post('/', async (c) => {
  const input = await parseJson(c, metalInput);
  const id = await guarded(() => createMetal(c.var.tenant, input));
  return c.json({ id }, 201);
});

/** One reference (the edit panel). */
api.get('/references/:id', async (c) => {
  const reference = await getMetalReference(c.var.tenant, c.req.param('id'));
  if (!reference) throw notFound();
  return c.json({ reference });
});

/** Admin only. Body `{ name, source, sourceType, active }`. */
api.put('/references/:id', async (c) => {
  const input = await parseJson(c, referenceInput);
  const found = await guarded(() => updateReference(c.var.tenant, c.req.param('id'), input));
  if (!found) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. Body `{ name }`. */
api.put('/:id', async (c) => {
  const { name } = await parseJson(c, metalRenameInput);
  if (!(await guarded(() => renameMetal(c.var.tenant, c.req.param('id'), name)))) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. 400 `{ issues: { delete } }` when the metal is in use. */
api.delete('/:id', async (c) => {
  if (!(await guarded(() => deleteMetal(c.var.tenant, c.req.param('id'))))) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. Body `{ name, source, sourceType, active }`: a new reference. 201 `{ id }`. */
api.post('/:id/references', async (c) => {
  const input = await parseJson(c, referenceInput);
  const id = await guarded(() => addReference(c.var.tenant, c.req.param('id'), input));
  if (!id) throw notFound();
  return c.json({ id }, 201);
});

export default api;
