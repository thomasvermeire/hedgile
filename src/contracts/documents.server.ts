import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { FieldInputError } from './input-error.js';
import { readPdf } from '../laimon/drafts.server.js';
import type { Attachment } from '../master-data/attachments.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { documentObjectTypes, type DocumentObjectType } from './documents.js';

export class DocumentInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'DocumentInputError';
  }
}

/** The table that holds each kind of object a document can be attached to. */
const tables: Record<DocumentObjectType, string> = {
  contract: 'contracts',
  delivery: 'deliveries',
  analysis: 'analyses',
  invoice: 'invoices',
};

async function objectExists(
  tenant: Tenant,
  objectType: DocumentObjectType,
  objectId: string
): Promise<boolean> {
  const table = tables[objectType];
  const row = await tenant.db.first(
    `SELECT id FROM ${table} WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, objectId]
  );
  return row !== null;
}

function safeFilename(name: string): string {
  const cleaned = name
    .replace(/[^\w.\- ]+/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'document.pdf';
}

const columns = `id, object_type AS "objectType", object_id AS "objectId", filename,
  content_type AS "contentType", size, r2_key AS "r2Key"`;

/** The documents attached to one contract, delivery, analysis or invoice, oldest first. */
export async function listDocuments(
  tenant: Tenant,
  objectType: DocumentObjectType,
  objectId: string
): Promise<Attachment[]> {
  return tenant.db.query<Attachment>(
    `SELECT ${columns} FROM attachments
      WHERE organisation_id = $1 AND object_type = $2 AND object_id = $3 ORDER BY created_at, id`,
    [tenant.organisationId, objectType, objectId]
  );
}

/**
 * Attach a PDF to a contract, delivery, analysis or invoice of this organisation: the file goes to
 * R2, the row and its audit entry are written together. Throws InvalidDocumentError for a file that
 * is not a PDF (or too large) and DocumentInputError for an object that is not the organisation's.
 */
export async function attachDocument(
  tenant: Tenant,
  bucket: R2Bucket,
  rawType: string,
  objectId: string,
  file: File
): Promise<string> {
  if (!(documentObjectTypes as readonly string[]).includes(rawType)) {
    throw new DocumentInputError(
      'objectType',
      'Documents attach to a contract, delivery, analysis or invoice'
    );
  }
  const objectType = rawType as DocumentObjectType;
  if (!(await objectExists(tenant, objectType, objectId))) {
    throw new DocumentInputError('objectId', `Choose one of your ${objectType}s`);
  }
  const pdf = await readPdf(file);
  const id = newId('att');
  const filename = safeFilename(file.name);
  const key = `${tenant.organisationId}/documents/${objectType}/${id}/${filename}`;
  await bucket.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'application/pdf', $7, $8)`,
        id,
        tenant.organisationId,
        objectType,
        objectId,
        key,
        filename,
        pdf.byteLength,
        tenant.userId
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'document.attached',
        objectType,
        objectId,
        details: { attachmentId: id, filename },
      }),
    ]);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  return id;
}
