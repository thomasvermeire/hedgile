import { Hono } from 'hono';
import { z } from 'zod';
import {
  addQualityStage,
  listQualityStages,
  setQualityStageActive,
  StageCodeTakenError,
  StageLockedError,
  updateQualityStage,
} from '../quality/stages.server.js';
import { newStageInput, stageInput } from '../quality/stages.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';

const api = new Hono<AppEnv>();

const activeInput = z.object({ active: z.boolean() });

api.get('/', async (c) => {
  const tenant = c.var.tenant;
  return c.json({ stages: await listQualityStages(tenant), isAdmin: tenant.role === 'admin' });
});

/** Admin only. Body `{ code, name, description?, sortOrder? }`; the stage starts active. */
api.post('/', async (c) => {
  const input = await parseJson(c, newStageInput);
  try {
    return c.json({ id: await addQualityStage(c.var.tenant, input) }, 201);
  } catch (error) {
    if (error instanceof StageCodeTakenError) badRequest('code', error.message);
    throw error;
  }
});

/** Admin only. Body `{ name, description?, sortOrder? }`. */
api.put('/:id', async (c) => {
  const input = await parseJson(c, stageInput);
  if (!(await updateQualityStage(c.var.tenant, c.req.param('id'), input))) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. Body `{ active: boolean }`; a locked stage answers 400 on `status`. */
api.put('/:id/active', async (c) => {
  const { active } = await parseJson(c, activeInput);
  try {
    if (!(await setQualityStageActive(c.var.tenant, c.req.param('id'), active))) throw notFound();
  } catch (error) {
    if (error instanceof StageLockedError) badRequest('status', error.message);
    throw error;
  }
  return c.json({ ok: true });
});

export default api;
