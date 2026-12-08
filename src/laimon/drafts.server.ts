import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { createCompany, type CompanyInput } from '../master-data/companies.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Extractor } from './claude.server.js';
import type { DraftFields } from './kinds.js';
import type { ExtractionKind } from './kinds.server.js';

export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export class InvalidDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDocumentError';
  }
}

export interface Draft {
  id: string;
  kind: string;
  status: 'draft' | 'confirmed' | 'discarded';
  filename: string;
  fields: DraftFields;
  objectId: string | null;
  createdAt: string;
}

function safeFilename(name: string): string {
  const cleaned = name
    .replace(/[^\w.\- ]+/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'document.pdf';
}

/** A PDF by content, not just by name: it must start with %PDF- and stay under the size limit. */
export async function readPdf(file: File): Promise<ArrayBuffer> {
  if (file.size === 0) throw new InvalidDocumentError('The file is empty');
  if (file.size > MAX_PDF_BYTES) throw new InvalidDocumentError('The PDF is larger than 10 MB');
  const buffer = await file.arrayBuffer();
  const head = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(5, buffer.byteLength)));
  if (head !== '%PDF-') throw new InvalidDocumentError('Only PDF documents can be read');
  return buffer;
}

/**
 * Store the PDF, let Laimon read it into a draft, and log the extraction in
 * the audit trail. Nothing else is written until the user confirms.
 */
export async function createDraft(
  tenant: Tenant,
  bucket: R2Bucket,
  extractor: Extractor,
  kind: ExtractionKind,
  file: File
): Promise<string> {
  const pdf = await readPdf(file);
  const id = newId('drf');
  const filename = safeFilename(file.name);
  const key = `${tenant.organisationId}/drafts/${id}/${filename}`;
  await bucket.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });

  let result: Awaited<ReturnType<Extractor['extract']>>;
  try {
    result = await extractor.extract(kind, pdf);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }

  await tenant.db.batch([
    sql(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6, 'application/pdf', $7, $8)`,
      id,
      tenant.organisationId,
      tenant.userId,
      kind.id,
      key,
      filename,
      pdf.byteLength,
      JSON.stringify(result.fields)
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.extracted',
      objectType: 'extraction_draft',
      objectId: id,
      details: { kind: kind.id, filename, model: result.model, fields: result.fields },
    }),
  ]);
  return id;
}

export async function getDraft(tenant: Tenant, id: string): Promise<Draft | null> {
  return tenant.db.first<Draft>(
    `SELECT id, kind, status, filename, fields, object_id AS "objectId", created_at AS "createdAt"
       FROM extraction_drafts WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

export class DraftClosedError extends Error {
  constructor() {
    super('This draft was already confirmed or discarded');
    this.name = 'DraftClosedError';
  }
}

/**
 * The user checked the draft: create the company from the values they
 * confirmed, attach the PDF to it, close the draft, and record what they changed.
 */
export async function confirmCompanyDraft(
  tenant: Tenant,
  draftId: string,
  input: CompanyInput
): Promise<string> {
  const draft = await tenant.db.first<{
    r2Key: string;
    filename: string;
    contentType: string;
    size: number;
    fields: DraftFields;
    status: string;
  }>(
    `SELECT r2_key AS "r2Key", filename, content_type AS "contentType", size, fields, status
       FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND kind = 'company'`,
    [tenant.organisationId, draftId]
  );
  if (!draft) throw new DraftClosedError();
  if (draft.status !== 'draft') throw new DraftClosedError();

  const extracted = draft.fields;
  const changedFields = Object.entries(input)
    .filter(([name, value]) => (extracted[name]?.value ?? null) !== (value ?? null))
    .map(([name]) => name);

  return createCompany(
    tenant,
    input,
    (companyId) => [
      sql(
        `INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
         VALUES ($1, $2, 'company', $3, $4, $5, $6, $7, $8)`,
        newId('att'),
        tenant.organisationId,
        companyId,
        draft.r2Key,
        draft.filename,
        draft.contentType,
        draft.size,
        tenant.userId
      ),
      sql(
        `UPDATE extraction_drafts SET status = 'confirmed', object_id = $1, confirmed_at = now_iso()
         WHERE organisation_id = $2 AND id = $3 AND status = 'draft'`,
        companyId,
        tenant.organisationId,
        draftId
      ),
    ],
    { source: 'laimon', draftId, changedFields }
  );
}

export async function discardDraft(
  tenant: Tenant,
  bucket: R2Bucket,
  draftId: string
): Promise<boolean> {
  const draft = await tenant.db.first<{ r2Key: string }>(
    `SELECT r2_key AS "r2Key" FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, draftId]
  );
  if (!draft) return false;
  await tenant.db.batch([
    sql(
      `UPDATE extraction_drafts SET status = 'discarded' WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      draftId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.discarded',
      objectType: 'extraction_draft',
      objectId: draftId,
    }),
  ]);
  await bucket.delete(draft.r2Key);
  return true;
}

/** A draft the user is confirming: the stored PDF and what Laimon read. */
export interface ClaimedDraft {
  id: string;
  kind: string;
  r2Key: string;
  filename: string;
  contentType: string;
  size: number;
  fields: DraftFields;
}

/**
 * Take an open draft of one of these kinds for confirmation: it is marked confirmed at once, so a second
 * confirmation (a double click) finds it closed and creates nothing twice. Give it back with
 * `releaseDraft` if creating the object fails. Throws DraftClosedError when there is no open draft.
 */
export async function claimDraft(
  tenant: Tenant,
  draftId: string,
  kinds: readonly string[]
): Promise<ClaimedDraft> {
  const draft = await tenant.db.first<ClaimedDraft>(
    `SELECT id, kind, r2_key AS "r2Key", filename, content_type AS "contentType", size, fields
       FROM extraction_drafts
      WHERE organisation_id = $1 AND id = $2 AND status = 'draft' AND kind = ANY($3::text[])`,
    [tenant.organisationId, draftId, [...kinds]]
  );
  if (!draft) throw new DraftClosedError();
  const claimed = await tenant.db.execute(
    `UPDATE extraction_drafts SET status = 'confirmed', confirmed_at = now_iso()
      WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, draftId]
  );
  if (claimed === 0) throw new DraftClosedError();
  return draft;
}

/** Reopen a claimed draft after creating its object failed. */
export async function releaseDraft(tenant: Tenant, draftId: string): Promise<void> {
  await tenant.db.execute(
    `UPDATE extraction_drafts SET status = 'draft', confirmed_at = NULL
      WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, draftId]
  );
}

/**
 * The user's confirmation, recorded: the PDF is attached to the object it created, the draft points at
 * that object and the audit trail says what Laimon read, what the user changed and what was linked.
 */
export async function finishDraft(
  tenant: Tenant,
  draft: ClaimedDraft,
  attachTo: { objectType: string; objectId: string },
  created: { objectType: string; objectId: string }[],
  details: Record<string, unknown>
): Promise<void> {
  await tenant.db.batch([
    sql(
      `INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      newId('att'),
      tenant.organisationId,
      attachTo.objectType,
      attachTo.objectId,
      draft.r2Key,
      draft.filename,
      draft.contentType,
      draft.size,
      tenant.userId
    ),
    sql(
      `UPDATE extraction_drafts SET object_id = $1 WHERE organisation_id = $2 AND id = $3`,
      attachTo.objectId,
      tenant.organisationId,
      draft.id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.confirmed',
      objectType: attachTo.objectType,
      objectId: attachTo.objectId,
      details: { source: 'laimon', draftId: draft.id, kind: draft.kind, created, ...details },
    }),
  ]);
}
