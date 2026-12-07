import { Hono } from 'hono';
import { readAttachment } from '../master-data/attachments.server.js';
import { notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** Download an attachment of the signed-in user's organisation (mounted at /attachments). */
api.get('/:attachmentId', async (c) => {
  const found = await readAttachment(c.var.tenant, c.env.ATTACHMENTS, c.req.param('attachmentId'));
  if (!found) throw notFound();
  const { attachment, body } = found;
  return new Response(body, {
    headers: {
      'Content-Type': attachment.contentType,
      'Content-Disposition': `inline; filename="${attachment.filename.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

export default api;
