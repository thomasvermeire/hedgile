import { Hono, type Context } from 'hono';
import { getReference } from '../master-data/references.server.js';
import { addManualPrice, getPricePage, PriceEntryError } from '../prices/prices.server.js';
import {
  acceptPrice,
  correctPrice,
  explainFlaggedPrice,
  laimonPriceAsk,
} from '../prices/review.server.js';
import { buildDownload, PriceFileError, uploadPrices } from '../prices/upload.server.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

function priceAsk(c: Context<AppEnv>) {
  return laimonPriceAsk(
    { config: c.var.config, fetch: c.var.deps.fetch },
    c.var.tenant.organisationName
  );
}

/** One metal reference (Market Data > Metals page): `{ reference: { id, metal, name, source } }`. */
api.get('/metals/:referenceId', async (c) => {
  const reference = await getReference(c.var.tenant, c.req.param('referenceId'));
  if (!reference) throw notFound();
  return c.json({ reference });
});

/**
 * The page of one metal reference: its unit, the source and time of the latest update, and every
 * price newest first (shown in the reference's unit, with the stored USD/kg next to it).
 */
api.get('/metals/:referenceId/prices', async (c) => {
  const page = await getPricePage(c.var.tenant, c.req.param('referenceId'), c.var.deps.now());
  if (!page) throw notFound();
  return c.json(page);
});

/**
 * Type in one price (the entry row). Body `{ date, value, postingDate? }`, the value in the
 * reference's unit. 201 `{ id }`; 400 on the field that cannot be accepted (a date the calendar does
 * not publish on, a date that already has a price, a future date outside test mode, a bad price).
 */
api.post('/metals/:referenceId/prices', async (c) => {
  const body: unknown = await c.req.json().catch(() => undefined);
  try {
    const id = await addManualPrice(
      c.var.tenant,
      c.req.param('referenceId'),
      body,
      c.var.deps.now()
    );
    if (!id) throw notFound();
    // a flagged price gets Laimon's explanation at once; without Laimon the rule-based text stands
    const explained = await explainFlaggedPrice(c.var.tenant, id, priceAsk(c));
    return c.json({ id, flagged: explained !== null, explanation: explained }, 201);
  } catch (error) {
    if (error instanceof PriceEntryError) badRequest(error.field, error.message);
    throw error;
  }
});

/**
 * Download prices in the layout of the Excel "Metal Quote Table" (CSV): `?referenceId=` for one
 * reference, none for every active reference in one file.
 */
api.get('/prices/download', async (c) => {
  const referenceId = new URL(c.req.url).searchParams.get('referenceId');
  const file = await buildDownload(c.var.tenant, referenceId || null);
  if (!file) throw notFound();
  return new Response(file.text, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file.fileName.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
    },
  });
});

/**
 * Upload a price file (multipart: `file`, optional `referenceId`; without it every column of the
 * file that names an active reference). 200 with the report `{ fileName, attachmentId, added,
 * addedByReference, skipped, ignoredColumns }`: what was refused is listed, never dropped silently.
 * 400 on `file` when it cannot be read at all.
 */
api.post('/prices/upload', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0)
    badRequest('file', 'Choose a price file to upload');
  const referenceId = form?.get('referenceId');
  try {
    const report = await uploadPrices(
      c.var.tenant,
      c.env.ATTACHMENTS,
      {
        fileName: file.name,
        contentType: file.type,
        bytes: await file.arrayBuffer(),
        referenceId: typeof referenceId === 'string' && referenceId ? referenceId : null,
      },
      c.var.deps.now()
    );
    if (!report) throw notFound();
    // each flagged price gets Laimon's explanation (at most a handful per upload; the rest keep the rule text)
    for (const flagged of report.flagged.slice(0, MAX_EXPLAINED)) {
      await explainFlaggedPrice(c.var.tenant, flagged.priceId, priceAsk(c));
    }
    return c.json(report);
  } catch (error) {
    if (error instanceof PriceFileError) badRequest('file', error.message);
    throw error;
  }
});

/** How many flagged prices of one upload Laimon explains at once. */
const MAX_EXPLAINED = 5;

/** Laimon's explanation of a flagged price (again); `{ explanation, source }`, 404 when it is not flagged. */
api.post('/prices/:priceId/explain', async (c) => {
  const result = await explainFlaggedPrice(c.var.tenant, c.req.param('priceId'), priceAsk(c));
  if (!result) throw notFound();
  return c.json(result);
});

/** Accept a flagged price as it is: it counts from now on. 204; 404 unknown, 400 when not flagged. */
api.post('/prices/:priceId/accept', async (c) => {
  try {
    if (!(await acceptPrice(c.var.tenant, c.req.param('priceId'), c.var.deps.now()))) {
      throw notFound();
    }
    return c.body(null, 204);
  } catch (error) {
    if (error instanceof PriceEntryError) badRequest(error.field, error.message);
    throw error;
  }
});

/** Correct a flagged price. Body `{ value }` in the reference's unit. 204; 400 on `value`. */
api.post('/prices/:priceId/correct', async (c) => {
  const body = (await c.req.json().catch(() => undefined)) as { value?: unknown } | undefined;
  try {
    if (
      !(await correctPrice(c.var.tenant, c.req.param('priceId'), body?.value, c.var.deps.now()))
    ) {
      throw notFound();
    }
    return c.body(null, 204);
  } catch (error) {
    if (error instanceof PriceEntryError) badRequest(error.field, error.message);
    throw error;
  }
});

export default api;
