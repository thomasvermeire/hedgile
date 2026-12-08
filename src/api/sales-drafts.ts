import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { LaimonDeclinedError, LaimonUnavailableError } from '../laimon/claude.server.js';
import { postingDateSchema } from '../posting/dates.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { generateSalesContractPdf } from '../sales-drafts/contract-pdf.server.js';
import { claudeSalesInterpreter } from '../sales-drafts/interpret.server.js';
import { clauseEditSchema } from '../sales-drafts/essentials.js';
import {
  createSalesDraft,
  discardSalesDraft,
  editClauses,
  getSalesDraft,
  listSalesDrafts,
  sendChatMessage,
  SalesDraftClosedError,
  SalesDraftIncompleteError,
  SalesDraftNotFoundError,
  setDraftCustomer,
  updateDraftHeader,
} from '../sales-drafts/sales-drafts.server.js';
import { notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';
import Anthropic from '@anthropic-ai/sdk';

/** Sales contract drafts: Laimon captures the essentials in chat, the user edits, a PDF is generated. */
const api = new Hono<AppEnv>();

function fail(c: Context<AppEnv>, error: unknown): Response {
  if (error instanceof SalesDraftNotFoundError) return c.json({ error: 'not_found' }, 404);
  if (error instanceof SalesDraftClosedError) {
    return c.json({ error: 'invalid', issues: { form: error.message } }, 400);
  }
  if (error instanceof SalesDraftIncompleteError) {
    return c.json({ error: 'invalid', issues: error.issues }, 400);
  }
  if (error instanceof LaimonUnavailableError) return c.json({ error: error.message }, 503);
  if (error instanceof LaimonDeclinedError) return c.json({ error: error.message }, 422);
  if (error instanceof Anthropic.RateLimitError) {
    return c.json({ error: 'Laimon is busy, try again in a minute' }, 429);
  }
  if (error instanceof Anthropic.APIError) {
    c.var.logger.error('Laimon could not read the sales contract message', {
      status: error.status,
      message: error.message,
    });
    return c.json({ error: 'Laimon could not answer right now' }, 502);
  }
  throw error;
}

const createBody = z.object({ postingDate: z.string().optional() }).default({});

api.post('/', async (c) => {
  const body = await parseJson(c, createBody);
  const testMode = await getTestMode(c.var.tenant);
  const now = c.var.deps.now();
  const postingDate = postingDateSchema({ testMode, today: now.toISOString().slice(0, 10) }).parse(
    body.postingDate
  );
  const id = await createSalesDraft(c.var.tenant, { postingDate, now });
  return c.json({ id, url: `/laimon/sales-drafts/${id}` }, 201);
});

api.get('/', async (c) => c.json({ drafts: await listSalesDrafts(c.var.tenant) }));

api.get('/:id', async (c) => {
  const draft = await getSalesDraft(c.var.tenant, c.req.param('id'));
  if (!draft || draft.status === 'discarded') return notFound();
  return c.json({ draft });
});

const messageBody = z.object({ content: z.string().trim().min(1).max(4000) });

/** One chat turn: Laimon reads the message into the draft and asks only for what is missing. */
api.post('/:id/messages', async (c) => {
  const { content } = await parseJson(c, messageBody);
  if (!c.var.config.ANTHROPIC_API_KEY) {
    return c.json({ error: new LaimonUnavailableError().message }, 503);
  }
  try {
    const interpreter = claudeSalesInterpreter({
      config: c.var.config,
      fetch: c.var.deps.fetch,
    });
    return c.json(await sendChatMessage(c.var.tenant, interpreter, c.req.param('id'), content));
  } catch (error) {
    return fail(c, error);
  }
});

api.put('/:id/customer', async (c) => {
  const { partnerId } = await parseJson(c, z.object({ partnerId: z.string().min(1) }));
  try {
    return c.json({ draft: await setDraftCustomer(c.var.tenant, c.req.param('id'), partnerId) });
  } catch (error) {
    return fail(c, error);
  }
});

const headerBody = z.object({
  contractNumber: z.string().trim().optional(),
  postingDate: z.string().optional(),
});

api.put('/:id/header', async (c) => {
  const body = await parseJson(c, headerBody);
  const now = c.var.deps.now();
  const postingDate =
    body.postingDate === undefined
      ? undefined
      : postingDateSchema({
          testMode: await getTestMode(c.var.tenant),
          today: now.toISOString().slice(0, 10),
        }).parse(body.postingDate);
  try {
    const draft = await updateDraftHeader(c.var.tenant, c.req.param('id'), {
      ...(body.contractNumber !== undefined ? { contractNumber: body.contractNumber } : {}),
      ...(postingDate !== undefined ? { postingDate } : {}),
    });
    return c.json({ draft });
  } catch (error) {
    return fail(c, error);
  }
});

/** The user edits the wording in place. */
api.put('/:id/clauses', async (c) => {
  const { clauses } = await parseJson(c, clauseEditSchema);
  try {
    return c.json({ draft: await editClauses(c.var.tenant, c.req.param('id'), clauses) });
  } catch (error) {
    return fail(c, error);
  }
});

/** Render the edited wording as the Hedgile PDF and attach it to the draft. */
api.post('/:id/generate', async (c) => {
  try {
    const result = await generateSalesContractPdf(
      c.var.tenant,
      c.env.ATTACHMENTS,
      c.req.param('id')
    );
    return c.json({ ...result, downloadUrl: `/attachments/${result.attachmentId}` }, 201);
  } catch (error) {
    return fail(c, error);
  }
});

api.post('/:id/discard', async (c) => {
  if (!(await discardSalesDraft(c.var.tenant, c.req.param('id')))) return notFound();
  return c.json({ ok: true });
});

export default api;
