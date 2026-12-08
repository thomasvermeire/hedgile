import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { notFound } from '../server/http.js';
import { parseJson, parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import {
  drillDown,
  getMetalReports,
  ReportRowNotFoundError,
  RunNotReadyError,
} from '../valuation/report.server.js';
import { compareValuationRuns } from '../valuation/compare.server.js';
import { getRun, listRuns, processRun, RunInputError, startRun } from '../valuation/runs.server.js';
import { startRunInput } from '../valuation/runs.js';

/**
 * Valuation runs (simulations) and the Metal Report they feed. A run is started with POST and processed
 * in the background; the browser polls GET /:id for its status and progress, and may poke
 * POST /:id/process when the run stays queued (the background task was cut off).
 */
const api = new Hono<AppEnv>();

function fail(c: Context<AppEnv>, error: unknown): Response {
  if (error instanceof RunInputError) {
    return c.json({ error: 'invalid', issues: { [error.field]: error.message } }, 400);
  }
  if (error instanceof RunNotReadyError) {
    return c.json({ error: 'not_ready', message: error.message }, 409);
  }
  if (error instanceof ReportRowNotFoundError) {
    return c.json({ error: 'not_found', message: error.message }, 404);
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

const compareQuery = z.object({ from: z.string().trim().min(1), to: z.string().trim().min(1) });

/** Two done runs side by side: `?from=<run>&to=<run>` (lines that became KNOWN, exposure difference per metal). */
api.get('/compare', async (c) => {
  const query = parseQuery(c, compareQuery);
  try {
    const result = await compareValuationRuns(c.var.tenant, query.from, query.to);
    if (!result) return notFound();
    return c.json(result);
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

api.get('/:id/report', async (c) => {
  try {
    const reports = await getMetalReports(c.var.tenant, c.req.param('id'));
    if (!reports) return notFound();
    return c.json(reports);
  } catch (error) {
    return fail(c, error);
  }
});

const drillQuery = z.object({ metal: z.string().trim().min(1), row: z.string().trim().min(1) });

/** The contracts, lots and hedging lines behind one figure: `?metal=Nickel&row=purchases.deliveredFixed`. */
api.get('/:id/drill', async (c) => {
  const query = parseQuery(c, drillQuery);
  try {
    const result = await drillDown(c.var.tenant, c.req.param('id'), query.metal, query.row);
    if (!result) return notFound();
    return c.json(result);
  } catch (error) {
    return fail(c, error);
  }
});

export default api;
