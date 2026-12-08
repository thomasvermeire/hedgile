import { Hono } from 'hono';
import { z } from 'zod';
import { attachDocument, listDocuments } from '../contracts/documents.server.js';
import { documentObjectTypes } from '../contracts/documents.js';
import { guardedWrite } from '../deliveries/api-support.js';
import { InvalidDocumentError } from '../laimon/drafts.server.js';
import { badRequest } from '../server/http.js';
import { parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const listQuery = z.object({
  objectType: z.enum(documentObjectTypes),
  objectId: z.string().min(1),
});

/** The PDFs attached to a contract, delivery, analysis or invoice (open them at /attachments/:id). */
api.get('/', async (c) => {
  const { objectType, objectId } = parseQuery(c, listQuery);
  const rows = await listDocuments(c.var.tenant, objectType, objectId);
  return c.json({
    documents: rows.map(({ r2Key: _r2Key, ...document }) => document),
  });
});

/** Attach a PDF: multipart with `objectType`, `objectId` and `file`. */
api.post('/', async (c) => {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return badRequest('file', 'Send the PDF as multipart form data');
  }
  const objectType = form.get('objectType');
  const objectId = form.get('objectId');
  const file = form.get('file');
  if (typeof objectType !== 'string') return badRequest('objectType', 'Required');
  if (typeof objectId !== 'string' || !objectId) return badRequest('objectId', 'Required');
  if (!(file instanceof File)) return badRequest('file', 'Choose a PDF');
  try {
    const id = await guardedWrite(() =>
      attachDocument(c.var.tenant, c.env.ATTACHMENTS, objectType, objectId, file)
    );
    return c.json({ id }, 201);
  } catch (error) {
    if (error instanceof InvalidDocumentError) return badRequest('file', error.message);
    throw error;
  }
});

export default api;
