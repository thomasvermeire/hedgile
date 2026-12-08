import { Hono } from 'hono';
import { badRequest, notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import {
  createPlant,
  createStorageLocation,
  DuplicateCodeError,
  getPlant,
  listPlants,
  listStorageLocationOptions,
  plantInput,
  plantUpdateInput,
  storageLocationInput,
  updatePlant,
  updateStorageLocation,
} from '../master-data/plants.server.js';

const api = new Hono<AppEnv>();

function rethrow(error: unknown): never {
  if (error instanceof DuplicateCodeError) badRequest('code', error.message);
  throw error;
}

api.get('/', async (c) => {
  const companyId = c.req.query('companyId');
  return c.json({ plants: await listPlants(c.var.tenant, companyId || undefined) });
});

/** The storage locations a goods receipt can select. */
api.get('/storage-location-options', async (c) =>
  c.json({ options: await listStorageLocationOptions(c.var.tenant) })
);

api.put('/storage-locations/:id', async (c) => {
  const input = await parseJson(c, storageLocationInput);
  try {
    if (!(await updateStorageLocation(c.var.tenant, c.req.param('id'), input))) notFound();
  } catch (error) {
    rethrow(error);
  }
  return c.json({ id: c.req.param('id') });
});

api.get('/:id', async (c) => {
  const plant = await getPlant(c.var.tenant, c.req.param('id'));
  if (!plant) throw notFound();
  return c.json(plant);
});

api.post('/', async (c) => {
  const input = await parseJson(c, plantInput);
  let id: string | null;
  try {
    id = await createPlant(c.var.tenant, input);
  } catch (error) {
    rethrow(error);
  }
  if (!id) badRequest('companyId', 'Choose a company');
  return c.json({ id }, 201);
});

api.put('/:id', async (c) => {
  const input = await parseJson(c, plantUpdateInput);
  try {
    if (!(await updatePlant(c.var.tenant, c.req.param('id'), input))) notFound();
  } catch (error) {
    rethrow(error);
  }
  return c.json({ id: c.req.param('id') });
});

api.post('/:id/storage-locations', async (c) => {
  const input = await parseJson(c, storageLocationInput);
  let id: string | null;
  try {
    id = await createStorageLocation(c.var.tenant, c.req.param('id'), input);
  } catch (error) {
    rethrow(error);
  }
  if (!id) notFound();
  return c.json({ id }, 201);
});

export default api;
