import type { Tenant } from '../tenancy/tenant.js';

export interface Attachment {
  id: string;
  objectType: string;
  objectId: string;
  filename: string;
  contentType: string;
  size: number;
  r2Key: string;
}

const columns =
  'id, object_type AS "objectType", object_id AS "objectId", filename, content_type AS "contentType", size, r2_key AS "r2Key"';

export async function listAttachments(tenant: Tenant, objectType: string): Promise<Attachment[]> {
  return tenant.db.query<Attachment>(
    `SELECT ${columns} FROM attachments WHERE organisation_id = $1 AND object_type = $2 ORDER BY created_at`,
    [tenant.organisationId, objectType]
  );
}

export async function getAttachment(tenant: Tenant, id: string): Promise<Attachment | null> {
  return tenant.db.first<Attachment>(
    `SELECT ${columns} FROM attachments WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

/**
 * Read an attachment's file from R2 (the bucket is passed in, not taken from a global).
 * Null when the row or the stored object is missing.
 */
export async function readAttachment(
  tenant: Tenant,
  bucket: R2Bucket,
  id: string
): Promise<{ attachment: Attachment; body: ReadableStream } | null> {
  const attachment = await getAttachment(tenant, id);
  if (!attachment) return null;
  const object = await bucket.get(attachment.r2Key);
  if (!object) return null;
  return { attachment, body: object.body };
}
