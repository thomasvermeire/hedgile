import { Hono } from 'hono';
import { badRequest, notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import {
  createMaterial,
  defaultQualityFromTypicalAnalysis,
  DuplicateCodeError,
  DuplicateInternalNumberError,
  getMaterial,
  listMaterialRows,
  listTypicalAnalyses,
  materialInput,
  updateMaterial,
} from '../master-data/materials.server.js';
import { listContractsOfMaterial } from '../master-data/related-contracts.server.js';

const api = new Hono<AppEnv>();

api.get('/', async (c) => {
  const [materials, analyses] = await Promise.all([
    listMaterialRows(c.var.tenant),
    listTypicalAnalyses(c.var.tenant),
  ]);
  return c.json({
    materials: materials.map((m) => ({ ...m, typicalAnalysis: analyses[m.id] ?? [] })),
  });
});

api.get('/:id', async (c) => {
  const material = await getMaterial(c.var.tenant, c.req.param('id'));
  if (!material) throw notFound();
  return c.json(material);
});

/** The contracts that have an item of this material (what the page's "Used in contracts" shows). */
api.get('/:id/contracts', async (c) => {
  if (!(await getMaterial(c.var.tenant, c.req.param('id')))) throw notFound();
  return c.json({ contracts: await listContractsOfMaterial(c.var.tenant, c.req.param('id')) });
});

/** The quality a contract item defaults to when this material is picked: its typical analysis as TA. */
api.get('/:id/default-quality', async (c) => {
  const quality = await defaultQualityFromTypicalAnalysis(c.var.tenant, c.req.param('id'));
  if (!quality) throw notFound();
  return c.json(quality);
});

api.post('/', async (c) => {
  const input = await parseJson(c, materialInput);
  try {
    return c.json({ id: await createMaterial(c.var.tenant, input) }, 201);
  } catch (error) {
    if (error instanceof DuplicateCodeError) throw badRequest('code', error.message);
    if (error instanceof DuplicateInternalNumberError)
      throw badRequest('internalNumber', error.message);
    throw error;
  }
});

api.put('/:id', async (c) => {
  const input = await parseJson(c, materialInput);
  try {
    if (!(await updateMaterial(c.var.tenant, c.req.param('id'), input))) throw notFound();
  } catch (error) {
    if (error instanceof DuplicateCodeError) throw badRequest('code', error.message);
    if (error instanceof DuplicateInternalNumberError)
      throw badRequest('internalNumber', error.message);
    throw error;
  }
  return c.json({ id: c.req.param('id') });
});

export default api;
