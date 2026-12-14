import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { createCompany, type CompanyInput } from '../master-data/companies.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { FieldInputError } from '../contracts/input-error.js';
import { snapshotOf, type ReadingRule } from '../reading-rules/rules.js';
import {
  activeRulesFor,
  activeRulesOfKind,
  draftVendor,
  rulesById,
} from '../reading-rules/rules.server.js';
import type { Extractor } from './claude.server.js';
import type { DraftFields, ExtractedField } from './kinds.js';
import { normaliseFields, type ExtractionKind } from './kinds.server.js';
import { MAX_PDF_BYTES } from './limits.js';
import {
  mergeReading,
  compareReadings,
  type ReadingChange,
  type ReadingSource,
} from './readings.js';
import { documentStateOf, type DocumentStatus } from './document-state.js';
import { getComparison, listReadings, readingStatement } from './readings.server.js';

export { MAX_PDF_BYTES };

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
  /** A draft made through Claude has no PDF until the person attaches it on the draft page. */
  hasFile: boolean;
}

export function safeFilename(name: string): string {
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

  // The rules for every vendor: the vendor is not known before the document is read.
  const rules = await activeRulesFor(tenant, kind.id, null);
  let result: Awaited<ReturnType<Extractor['extract']>>;
  try {
    result = await extractor.extract(kind, pdf, rules);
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
    readingStatement(tenant, {
      draftId: id,
      source: 'laimon',
      model: result.model,
      kind: kind.id,
      fields: result.fields,
      previousFields: null,
      applied: [],
      rules: snapshotOf(rules),
    }),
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

/** A reading cannot go into this draft: it is closed (a new draft is needed) or of another kind. */
export class DraftRereadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DraftRereadError';
  }
}

export interface ClaudeDraft {
  id: string;
  filename: string;
  fields: DraftFields;
  /** The reading version this call saved (1 for the first reading of a draft). */
  version: number;
  /** For a re-reading: what changed against the draft before, and which values the draft kept. */
  changes: ReadingChange[];
}

/**
 * A draft made by Claude through the connector: Claude read the PDF itself and passes what it read, so no
 * Anthropic model is called here and there is no file yet (the person attaches it on the draft page).
 * The caller's tenant is the Claude one (`viaClaude`), so the audit row says via Claude under the person's name.
 *
 * With a documentId the reading goes into that draft: the first reading of an uploaded document fills it;
 * a later reading of a draft that is still open is saved as a new version and merged (`mergeReading`:
 * hand-edited values stay, the rest takes the new reading). A confirmed or discarded draft is refused.
 */
export async function createClaudeDraft(
  tenant: Tenant,
  kind: ExtractionKind,
  fileName: string,
  rawFields: Record<string, ExtractedField>,
  documentId?: string
): Promise<ClaudeDraft> {
  const read = normaliseFields(kind, rawFields);
  await checkRuleIds(tenant, kind.id, read);
  // Claude is shown every active rule of the kind (list_document_kinds), so these are the ones in force.
  const rules = await activeRulesOfKind(tenant, kind.id);
  if (documentId) {
    // The person uploaded the PDF in Hedgile, or this draft is read again: it is the same draft either way.
    const document = await getUnreadDocument(tenant, documentId);
    if (!document) throw new DraftClosedError();
    if (document.status !== 'draft')
      throw new DraftRereadError(newDraftNeeded(documentId, document.status));
    if (document.kind !== UNREAD_KIND && document.kind !== kind.id) {
      throw new DraftRereadError(
        `Draft ${documentId} is a ${document.kind} draft: read it again as ${document.kind}, or start a new draft for another kind`
      );
    }
    const saved = await saveReading(tenant, document, kind, read, {
      source: 'claude',
      model: null,
      rules,
    });
    return { id: documentId, filename: document.filename, ...saved };
  }
  const id = newId('drf');
  const filename = safeFilename(fileName);
  await tenant.db.batch([
    sql(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, filename, fields)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6)`,
      id,
      tenant.organisationId,
      tenant.userId,
      kind.id,
      filename,
      JSON.stringify(read)
    ),
    readingStatement(tenant, {
      draftId: id,
      source: 'claude',
      model: null,
      kind: kind.id,
      fields: read,
      previousFields: null,
      applied: [],
      rules: snapshotOf(rules),
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'laimon.extracted',
      objectType: 'extraction_draft',
      objectId: id,
      details: { kind: kind.id, filename, model: null, source: 'claude', fields: read },
    }),
  ]);
  return { id, filename, fields: read, version: 1, changes: [] };
}

/** A `ruleId` on a field must be a rule of this organisation for this kind of document. */
async function checkRuleIds(tenant: Tenant, kindId: string, read: DraftFields): Promise<void> {
  const used = Object.entries(read).filter(([, f]) => f.ruleId);
  if (used.length === 0) return;
  const found = await rulesById(tenant, [...new Set(used.map(([, f]) => f.ruleId as string))]);
  for (const [name, field] of used) {
    const rule = found[field.ruleId as string];
    if (!rule || rule.kind !== kindId) {
      throw new FieldInputError(
        `fields.${name}.ruleId`,
        `There is no reading rule ${field.ruleId} for ${kindId} documents (see list_document_kinds)`
      );
    }
  }
}

/**
 * Save a reading as the next version of an open draft and merge it into the draft (`mergeReading`:
 * hand-edited values stay, the rest takes the new reading). The first reading of an uploaded, unread
 * document fills the draft. Used by Claude's `create_document_draft` and by Hedgile's own re-read.
 */
async function saveReading(
  tenant: Tenant,
  document: UploadedDocument,
  kind: ExtractionKind,
  read: DraftFields,
  how: { source: 'claude' | 'laimon'; model: string | null; rules: readonly ReadingRule[] }
): Promise<Pick<ClaudeDraft, 'fields' | 'version' | 'changes'>> {
  const first = document.kind === UNREAD_KIND;
  const current = first ? null : ((await getDraft(tenant, document.id))?.fields ?? {});
  const merged = current ? mergeReading(current, read) : { fields: read, applied: [] };
  await tenant.db.batch([
    sql(
      `UPDATE extraction_drafts SET kind = $1, fields = $2
        WHERE organisation_id = $3 AND id = $4 AND status = 'draft' AND kind = $5`,
      kind.id,
      JSON.stringify(merged.fields),
      tenant.organisationId,
      document.id,
      document.kind
    ),
    readingStatement(tenant, {
      draftId: document.id,
      source: how.source,
      model: how.model,
      kind: kind.id,
      fields: read,
      previousFields: current,
      applied: merged.applied,
      rules: snapshotOf(how.rules),
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: first ? 'laimon.extracted' : 'laimon.reread',
      objectType: 'extraction_draft',
      objectId: document.id,
      details: {
        kind: kind.id,
        filename: document.filename,
        model: how.model,
        source: how.source,
        fields: read,
        rules: how.rules.map((r) => r.id),
        ...(current ? { changed: compareReadings(current, read, merged.applied) } : {}),
      },
    }),
  ]);
  const readings = await listReadings(tenant, document.id);
  const comparison = current ? await getComparison(tenant, document.id) : null;
  return {
    fields: merged.fields,
    version: readings[readings.length - 1]?.version ?? 1,
    changes: comparison?.changes ?? [],
  };
}

/** Re-reading with Laimon is not possible for this draft (nothing read yet, no PDF, closed). */
export class RereadUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RereadUnavailableError';
  }
}

/**
 * "Re-read with current rules" when Laimon is configured: the stored PDF is read again, server-side, with
 * the rules in force now (those for every vendor and those for the draft's vendor) in the prompt, and the
 * result is saved as the next reading version of the same draft, merged like Claude's re-reading.
 * Without Laimon the caller shows the sentence to ask Claude instead.
 */
export async function rereadWithLaimon(
  tenant: Tenant,
  bucket: R2Bucket,
  extractor: Extractor,
  kinds: Record<string, ExtractionKind>,
  draftId: string
): Promise<{ version: number; changes: ReadingChange[]; rules: number }> {
  const document = await getUnreadDocument(tenant, draftId);
  if (!document) throw new DraftClosedError();
  if (document.status !== 'draft') throw new DraftClosedError();
  const kind = kinds[document.kind];
  if (!kind) {
    throw new RereadUnavailableError(
      'This document has not been read yet: ask Claude to read it, then re-read it with the rules'
    );
  }
  if (!document.r2Key) {
    throw new RereadUnavailableError('Attach the PDF to this draft before it is read again');
  }
  const object = await bucket.get(document.r2Key);
  if (!object) throw new RereadUnavailableError('The PDF of this draft is not stored');
  const pdf = await new Response(object.body).arrayBuffer();
  const current = (await getDraft(tenant, draftId))?.fields ?? {};
  const vendor = await draftVendor(tenant, kind.id, current);
  const rules = await activeRulesFor(tenant, kind.id, vendor?.id ?? null);
  const result = await extractor.extract(kind, pdf, rules);
  const read = normaliseFields(kind, result.fields);
  await checkRuleIds(tenant, kind.id, read);
  const saved = await saveReading(tenant, document, kind, read, {
    source: 'laimon',
    model: result.model,
    rules,
  });
  return { version: saved.version, changes: saved.changes, rules: rules.length };
}

/** The refusal for a draft that is no longer open: re-reading needs a new draft. */
export function newDraftNeeded(draftId: string, status: string): string {
  return `Draft ${draftId} was already ${status}, so it cannot be read again: a new draft is needed. Ask the person to upload the PDF again on the New document page, or start a new draft with create_document_draft without documentId.`;
}

/** What attaching a PDF to a draft did. */
export interface AttachedFile {
  /** An earlier PDF was there and is gone now. */
  replaced: boolean;
  /**
   * The draft was read from the earlier PDF, so its values may not belong to the new one: the caller
   * has it read again (a first PDF is the one already read; an unread document waits for Claude).
   */
  needsReading: boolean;
}

/**
 * The person drops or browses the PDF on the draft page: it is checked as a PDF, stored for this draft
 * (an earlier file is replaced and its R2 object deleted, and the draft takes the new file's name) and
 * logged. Only while the draft is open. Returns null when there is no such draft in the organisation.
 */
export async function attachDraftFile(
  tenant: Tenant,
  bucket: R2Bucket,
  draftId: string,
  file: File
): Promise<AttachedFile | null> {
  const draft = await tenant.db.first<{
    status: string;
    kind: string;
    filename: string;
    r2Key: string | null;
  }>(
    `SELECT status, kind, filename, r2_key AS "r2Key" FROM extraction_drafts WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, draftId]
  );
  if (!draft) return null;
  if (draft.status !== 'draft') throw new DraftClosedError();
  const pdf = await readPdf(file);
  const replaced = draft.r2Key !== null;
  // A replacing PDF gives the draft its name; a first one keeps the name the draft was read under.
  const filename = replaced ? safeFilename(file.name) : draft.filename;
  const key = `${tenant.organisationId}/drafts/${draftId}/${newId('f')}-${filename}`;
  await bucket.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
  try {
    await tenant.db.batch([
      sql(
        `UPDATE extraction_drafts SET r2_key = $1, content_type = 'application/pdf', size = $2, filename = $3
          WHERE organisation_id = $4 AND id = $5 AND status = 'draft'`,
        key,
        pdf.byteLength,
        filename,
        tenant.organisationId,
        draftId
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'laimon.file_attached',
        objectType: 'extraction_draft',
        objectId: draftId,
        details: {
          filename: safeFilename(file.name),
          size: pdf.byteLength,
          replaced: draft.r2Key !== null,
        },
      }),
    ]);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  if (draft.r2Key) await bucket.delete(draft.r2Key);
  return { replaced, needsReading: replaced && draft.kind !== UNREAD_KIND };
}

/**
 * The stored PDF of a draft of the signed-in person's organisation, to view it: null when the draft is
 * not theirs, has no file yet or the object is gone. Any status: a confirmed draft's PDF stays viewable.
 */
export async function readDraftFile(
  tenant: Tenant,
  bucket: R2Bucket,
  draftId: string
): Promise<{ filename: string; body: ReadableStream } | null> {
  const draft = await tenant.db.first<{ filename: string; r2Key: string | null }>(
    `SELECT filename, r2_key AS "r2Key" FROM extraction_drafts WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, draftId]
  );
  if (!draft?.r2Key) return null;
  const object = await bucket.get(draft.r2Key);
  if (!object) return null;
  return { filename: draft.filename, body: object.body };
}

/** What a draft of a document nobody has read yet is called: the PDF is stored, `fields` is empty. */
export const UNREAD_KIND = 'document';

export interface UploadedDocument {
  id: string;
  filename: string;
  size: number | null;
  status: 'draft' | 'confirmed' | 'discarded';
  kind: string;
  r2Key: string | null;
  uploadedBy: string | null;
  userId: string;
  uploadedAt: string;
}

const DOCUMENT_COLUMNS = `d.id, d.filename, d.size, d.status, d.kind, d.r2_key AS "r2Key",
  COALESCE(u.name, u.email) AS "uploadedBy", d.user_id AS "userId", d.created_at AS "uploadedAt"`;

/** How many read drafts the New document page lists under "Drafted, ready to check". */
export const DRAFTED_LIMIT = 20;

/**
 * The documents that were read into a draft (by Claude or Laimon) and still wait for a person to check and
 * confirm them, newest first: the New document page links each to its draft page. Unread documents and
 * confirmed or discarded drafts are left out.
 */
export async function listDraftedDocuments(
  tenant: Tenant,
  limit: number = DRAFTED_LIMIT
): Promise<UploadedDocument[]> {
  return tenant.db.query<UploadedDocument>(
    `SELECT ${DOCUMENT_COLUMNS}
       FROM extraction_drafts d LEFT JOIN users u ON u.id = d.user_id
      WHERE d.organisation_id = $1 AND d.kind <> $2 AND d.status = 'draft'
      ORDER BY d.created_at DESC, d.id
      LIMIT $3`,
    [tenant.organisationId, UNREAD_KIND, limit]
  );
}

/**
 * The person uploads a PDF once, in Hedgile: it is stored and waits, unread, for Claude to fetch it through
 * the connector and draft it. Any member may upload. Nothing but the file and the draft row is written.
 */
export async function uploadDocument(
  tenant: Tenant,
  bucket: R2Bucket,
  file: File
): Promise<{ id: string; filename: string }> {
  const pdf = await readPdf(file);
  const id = newId('drf');
  const filename = safeFilename(file.name);
  const key = `${tenant.organisationId}/drafts/${id}/${filename}`;
  await bucket.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
         VALUES ($1, $2, $3, $4, 'draft', $5, $6, 'application/pdf', $7, '{}')`,
        id,
        tenant.organisationId,
        tenant.userId,
        UNREAD_KIND,
        key,
        filename,
        pdf.byteLength
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'laimon.document_uploaded',
        objectType: 'extraction_draft',
        objectId: id,
        details: { filename, size: pdf.byteLength },
      }),
    ]);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  return { id, filename };
}

/** The documents uploaded and not read yet, newest first. */
export async function listUnreadDocuments(tenant: Tenant): Promise<UploadedDocument[]> {
  return tenant.db.query<UploadedDocument>(
    `SELECT ${DOCUMENT_COLUMNS}
       FROM extraction_drafts d LEFT JOIN users u ON u.id = d.user_id
      WHERE d.organisation_id = $1 AND d.kind = $2 AND d.status = 'draft'
      ORDER BY d.created_at DESC, d.id`,
    [tenant.organisationId, UNREAD_KIND]
  );
}

/** Any draft of this organisation as a document row (null for another organisation's or unknown ids). */
export async function getUnreadDocument(
  tenant: Tenant,
  id: string
): Promise<UploadedDocument | null> {
  return tenant.db.first<UploadedDocument>(
    `SELECT ${DOCUMENT_COLUMNS}
       FROM extraction_drafts d LEFT JOIN users u ON u.id = d.user_id
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, id]
  );
}

/**
 * Where an uploaded document stands, for its page: the draft's state, its latest reading (version, when,
 * which source) and the record it created. Null for an unknown id or another organisation's draft.
 */
export async function getDocumentStatus(
  tenant: Tenant,
  id: string
): Promise<DocumentStatus | null> {
  const row = await tenant.db.first<{
    id: string;
    filename: string;
    kind: string;
    status: 'draft' | 'confirmed' | 'discarded';
    objectId: string | null;
    version: number | null;
    readAt: string | null;
    readSource: ReadingSource | null;
    previousFields: DraftFields | null;
    fields: DraftFields | null;
  }>(
    `SELECT d.id, d.filename, d.kind, d.status, d.object_id AS "objectId",
            r.version, r.created_at AS "readAt", r.source AS "readSource",
            r.previous_fields AS "previousFields", r.fields
       FROM extraction_drafts d
       LEFT JOIN LATERAL (
         SELECT version, created_at, source, previous_fields, fields
           FROM draft_readings
          WHERE organisation_id = d.organisation_id AND draft_id = d.id
          ORDER BY version DESC LIMIT 1
       ) r ON TRUE
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, id]
  );
  if (!row) return null;
  const latestChangedFields =
    row.previousFields !== null &&
    row.fields !== null &&
    compareReadings(row.previousFields, row.fields, []).length > 0;
  return {
    id: row.id,
    filename: row.filename,
    kind: row.kind,
    state: documentStateOf({
      kind: row.kind,
      status: row.status,
      readingVersion: row.version,
      latestChangedFields,
    }),
    readingVersion: row.version,
    readAt: row.readAt,
    readSource: row.readSource,
    objectId: row.objectId,
  };
}

export async function getDraft(tenant: Tenant, id: string): Promise<Draft | null> {
  return tenant.db.first<Draft>(
    `SELECT id, kind, status, filename, fields, object_id AS "objectId", created_at AS "createdAt",
            (r2_key IS NOT NULL) AS "hasFile"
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

/** Confirming needs the PDF: a draft made through Claude gets it on the draft page. */
export class DraftFileMissingError extends Error {
  constructor() {
    super('Attach the PDF to this draft before you confirm it');
    this.name = 'DraftFileMissingError';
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
    r2Key: string | null;
    filename: string;
    contentType: string | null;
    size: number | null;
    fields: DraftFields;
    status: string;
  }>(
    `SELECT r2_key AS "r2Key", filename, content_type AS "contentType", size, fields, status
       FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND kind = 'company'`,
    [tenant.organisationId, draftId]
  );
  if (!draft) throw new DraftClosedError();
  if (draft.status !== 'draft') throw new DraftClosedError();
  const { r2Key, contentType, size } = draft;
  if (r2Key === null || contentType === null || size === null) throw new DraftFileMissingError();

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
        r2Key,
        draft.filename,
        contentType,
        size,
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
  const draft = await tenant.db.first<{ r2Key: string | null }>(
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
  if (draft.r2Key) await bucket.delete(draft.r2Key);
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
  const draft = await tenant.db.first<
    Omit<ClaimedDraft, 'r2Key' | 'contentType' | 'size'> & {
      r2Key: string | null;
      contentType: string | null;
      size: number | null;
    }
  >(
    `SELECT id, kind, r2_key AS "r2Key", filename, content_type AS "contentType", size, fields
       FROM extraction_drafts
      WHERE organisation_id = $1 AND id = $2 AND status = 'draft' AND kind = ANY($3::text[])`,
    [tenant.organisationId, draftId, [...kinds]]
  );
  if (!draft) throw new DraftClosedError();
  if (draft.r2Key === null || draft.contentType === null || draft.size === null) {
    throw new DraftFileMissingError();
  }
  const claimed = await tenant.db.execute(
    `UPDATE extraction_drafts SET status = 'confirmed', confirmed_at = now_iso()
      WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, draftId]
  );
  if (claimed === 0) throw new DraftClosedError();
  return { ...draft, r2Key: draft.r2Key, contentType: draft.contentType, size: draft.size };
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
  await tenant.db.batch(finishDraftStatements(tenant, draft, attachTo, created, details));
}

/** The writes of `finishDraft`, for a caller that adds them to its own atomic batch. */
export function finishDraftStatements(
  tenant: Tenant,
  draft: ClaimedDraft,
  attachTo: { objectType: string; objectId: string },
  created: { objectType: string; objectId: string }[],
  details: Record<string, unknown>
): Statement[] {
  return [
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
  ];
}

/**
 * The claim of a draft as the FIRST statement of the batch that writes what it confirms: the draft becomes
 * `confirmed` and points at the object, or, when it is no longer open (a second confirmation got there first,
 * it was discarded, or it is already linked), the statement fails (division by zero) and the whole batch
 * is rolled back. Open means status `draft`, or `confirmed` without an object: a draft the confirm before
 * bug 6b1f1132 left half saved.
 */
export function claimDraftStatement(tenant: Tenant, draftId: string, objectId: string): Statement {
  return sql(
    `WITH claimed AS (
       UPDATE extraction_drafts SET status = 'confirmed', confirmed_at = now_iso(), object_id = $3
        WHERE organisation_id = $1 AND id = $2
          AND (status = 'draft' OR (status = 'confirmed' AND object_id IS NULL))
        RETURNING id
     )
     SELECT 1 / (SELECT COUNT(*)::int FROM claimed) AS claimed`,
    tenant.organisationId,
    draftId,
    objectId
  );
}
