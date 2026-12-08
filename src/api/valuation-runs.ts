import { Hono, type Context } from 'hono';
import { notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import { getRun, listRuns, processRun, RunInputError, startRun } from '../valuation/runs.server.js';
import { startRunInput } from '../valuation/runs.js';

/**
 * Valuation runs (simulations). A run is started with POST and processed
 * in the background; the browser polls GET /:id for its status and progress, and may poke
 * POST /:id/process when the run stays queued (the background task was cut off).
 */
const api = new Hono<AppEnv>();

function fail(c: Context<AppEnv>, error: unknown): Response {
  if (error instanceof RunInputError) {
    return c.json({ error: 'invalid', issues: { [error.field]: error.message } }, 400);
  }
  throw error;
}

/** Starts the task through the injected runner or `waitUntil`; without either it is awaited before answering. */
async function background(c: Context<AppEnv>, task: () => Promise<unknown>): Promise<void> {
  const guarded = () =>
    task().then(
      () => undefined,
      () => undefined
    );
  if (c.var.deps.runInBackground) {
    c.var.deps.runInBackground(guarded);
    return;
  }
  try {
    c.executionCtx.waitUntil(guarded());
  } catch {
    await guarded();
  }
}

api.get('/', async (c) => c.json({ runs: await listRuns(c.var.tenant) }));

api.post('/', async (c) => {
  try {
    const input = await parseJson(c, startRunInput);
    const run = await startRun(c.var.tenant, input, {
      today: c.var.deps.now().toISOString().slice(0, 10),
    });
    await background(c, () => processRun(c.var.tenant, run.id, { now: c.var.deps.now }));
    return c.json({ run: (await getRun(c.var.tenant, run.id)) ?? run }, 202);
  } catch (error) {
    return fail(c, error);
  }
});

api.get('/:id', async (c) => {
  const run = await getRun(c.var.tenant, c.req.param('id'));
  if (!run) return notFound();
  return c.json({ run });
});

/** Takes a queued (or stalled) run and processes it now; a run already being processed is left alone. */
api.post('/:id/process', async (c) => {
  const id = c.req.param('id');
  if (!(await getRun(c.var.tenant, id))) return notFound();
  const run = await processRun(c.var.tenant, id, { now: c.var.deps.now });
  return c.json({ run });
});

export default api;
