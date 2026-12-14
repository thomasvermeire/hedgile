/**
 * Documents through Claude: the person gives Claude a PDF in claude.ai, Claude reads it itself and
 * passes what it read as a draft (value, confidence, evidence per field). Hedgile then asks the person
 * to check the values, attach the PDF and confirm; Claude never creates the contract, invoice or
 * certificate itself, and no AI key of Hedgile's is involved.
 */
import { z } from 'zod';
import { blDateProblem } from '../../deliveries/references.js';
import {
  createClaudeDraft,
  DraftRereadError,
  getUnreadDocument,
  listUnreadDocuments,
  newDraftNeeded,
  UNREAD_KIND,
} from '../../laimon/drafts.server.js';
import { contractDraftProblems } from '../../laimon/contract-draft.js';
import {
  MONEY_FIELDS,
  invoiceMoneyProblems,
  normaliseMoneyValue,
} from '../../laimon/invoice-draft-money.js';
import { invoiceWeightProblems } from '../../laimon/invoice-draft-weights.js';
import { listReadings } from '../../laimon/readings.server.js';
import { DOCUMENT_RULES, documentExtractionKinds } from '../../laimon/kinds.server.js';
import { referencesFromDraft } from '../../linking/draft-references.js';
import { partnerChoices, proposeLinks } from '../../linking/linking.server.js';
import { activeRulesOfKind } from '../../reading-rules/rules.server.js';
import { urls } from '../urls.js';
import { paginate, pageFields } from './paging.js';
import { ContentResult, organisationTool, ToolError } from './types.js';

import type { Tenant } from '../../tenancy/tenant.js';

/**
 * A document whose draft is still open: not read yet, or read into a draft that is not confirmed, which can
 * be read again. A confirmed or discarded draft is refused with the way forward (a new draft).
 */
async function requireOpenDocument(tenant: Tenant, documentId: string) {
  const document = await getUnreadDocument(tenant, documentId);
  if (!document) throw new ToolError(`There is no document ${documentId} in this organisation`);
  if (document.status !== 'draft') throw new ToolError(newDraftNeeded(documentId, document.status));
  return document;
}

export const listDocumentsTool = organisationTool({
  name: 'list_documents',
  title: 'Documents the person uploaded in Hedgile, not read yet',
  description:
    'The PDFs people uploaded on the New document page of Hedgile that nobody has read yet (id, filename, who uploaded it, when, url). Fetch one with get_document, read it, then call create_document_draft with its documentId.',
  readOnly: true,
  input: z.object({ ...pageFields }),
  run: async (ctx, input) => {
    const page = paginate(await listUnreadDocuments(ctx.tenant), input);
    return {
      ...page,
      items: page.items.map((d) => ({
        id: d.id,
        filename: d.filename,
        size: d.size,
        uploadedBy: d.uploadedBy,
        uploadedAt: d.uploadedAt,
        url: urls(ctx.baseUrl).draft(d.id),
      })),
    };
  },
});

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export const getDocumentTool = organisationTool({
  name: 'get_document',
  title: 'Fetch an uploaded PDF to read it',
  description:
    'Fetch the PDF of an uploaded document (documentId from list_documents or from the person). The PDF comes back as an embedded resource (application/pdf) in the result: read it, then call list_document_kinds and create_document_draft with this documentId. Also works for a document already read into a draft that is not confirmed yet (to read it again and save a corrected reading); a confirmed or discarded draft is refused, a new draft is needed.',
  readOnly: true,
  input: z.object({ documentId: z.string().trim().min(1) }),
  run: async (ctx, input) => {
    const document = await requireOpenDocument(ctx.tenant, input.documentId);
    const readings = await listReadings(ctx.tenant, document.id);
    const object = document.r2Key ? await ctx.bucket.get(document.r2Key) : null;
    if (!object) throw new ToolError(`The PDF of document ${document.id} is not stored`);
    const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
    return new ContentResult(
      {
        id: document.id,
        filename: document.filename,
        size: bytes.byteLength,
        kindsHint: documentExtractionKinds.map((k) => k.id),
        kind: document.kind === UNREAD_KIND ? null : document.kind,
        readings: readings.length,
        url: urls(ctx.baseUrl).draft(document.id),
      },
      [
        {
          type: 'text',
          text: `Document ${document.id}: ${document.filename} (${bytes.byteLength} bytes), the PDF is attached to this result. ${readings.length > 0 ? `It was already read ${readings.length} time(s) into a ${document.kind} draft that is not confirmed: reading it again saves a new version; values the person edited by hand are kept until they accept the new one. ` : ''}Next: read it, call list_document_kinds, then create_document_draft with documentId "${document.id}", the kind and every field.`,
        },
        {
          type: 'resource',
          resource: {
            uri: `hedgile://documents/${document.id}`,
            mimeType: 'application/pdf',
            blob: base64(bytes),
          },
        },
      ]
    );
  },
});

export const listDocumentKindsTool = organisationTool({
  name: 'list_document_kinds',
  title: 'List the document kinds Hedgile can read into a draft',
  description:
    'The kinds of document you can put in Hedgile (purchase contract, sales contract, provisional invoice, final invoice, certificate of inspection, certificate of analysis), with the fields of each (name and label), the rules for reading them and the reading rules this team taught for each kind (readingRules: id, instruction, optional worked example as an illustration only, and the vendor it is only for, if any). Follow the rules that apply to the document in front of you: those without a vendor always, those with a vendor only when the document is from that vendor. When a rule shaped a value, pass its id as ruleId of that field in create_document_draft. Call it before create_document_draft, read the PDF yourself, then pass every field.',
  readOnly: true,
  input: z.object({}),
  run: async (ctx) => ({
    rules: DOCUMENT_RULES,
    kinds: await Promise.all(
      documentExtractionKinds.map(async (kind) => ({
        id: kind.id,
        label: kind.label,
        instructions: kind.instructions,
        fields: Object.entries(kind.fields).map(([name, label]) => ({ name, label })),
        readingRules: (await activeRulesOfKind(ctx.tenant, kind.id)).map((r) => ({
          id: r.id,
          instruction: r.instruction,
          example: r.example,
          vendor: r.partnerId ? { id: r.partnerId, name: r.partnerName } : null,
        })),
      }))
    ),
  }),
});

const readField = z
  .object({
    value: z.string().nullable().describe('The value exactly as printed, or null when not found.'),
    confidence: z.number().min(0).max(1).describe('0 to 1: how sure you are the value is right.'),
    evidence: z.string().nullable().describe('The passage of the document you read it from.'),
    page: z
      .number()
      .int()
      .positive()
      .nullish()
      .describe('The 1-based PDF page the evidence is on, when you know it.'),
    ruleId: z
      .string()
      .trim()
      .min(1)
      .nullish()
      .describe(
        'The id of the reading rule (list_document_kinds) that shaped this value, if one did.'
      ),
  })
  .strict();

export const createDocumentDraftTool = organisationTool({
  name: 'create_document_draft',
  title: 'Create a draft from a document you read',
  description:
    'Save what you read from a document as a draft for the person to check. kind is an id from list_document_kinds; fileName is the PDF\'s name; fields has every field of the kind: { "<field>": { value: string|null, confidence: 0..1, evidence: string|null, page?: positive integer, ruleId?: string } } (null when the document does not say; ruleId only when a reading rule from list_document_kinds shaped the value). With documentId of a draft that already has a reading, this saves a new reading version of the same draft: the person sees old and new values side by side and accepts them, and values they edited by hand are never overwritten; a confirmed draft cannot be read again (a new draft is needed). Nothing but the draft is created: the person opens the returned url, checks the values, attaches the PDF and confirms. Give them the url and the next step; never create the contract, invoice or certificate yourself.',
  readOnly: false,
  input: z.object({
    kind: z.string().trim().min(1),
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe("The PDF's file name (needed without documentId)."),
    documentId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'An uploaded document from list_documents: its draft is filled and its PDF is already attached. Also a draft that is not confirmed yet: the reading is saved as a new version of that draft (use the same kind).'
      ),
    fields: z.record(z.string(), readField),
  }),
  run: async (ctx, input) => {
    const kind = documentExtractionKinds.find((k) => k.id === input.kind);
    if (!kind) {
      throw new ToolError(
        `kind: "${input.kind}" is not a document kind. Use one of: ${documentExtractionKinds.map((k) => k.id).join(', ')}`
      );
    }
    const names = Object.keys(kind.fields);
    const missing = names.filter((n) => !(n in input.fields));
    const unknown = Object.keys(input.fields).filter((n) => !names.includes(n));
    if (missing.length > 0 || unknown.length > 0) {
      throw new ToolError(
        [
          `fields: a ${kind.id} draft has exactly the fields ${names.join(', ')}.`,
          ...(missing.length > 0
            ? [`Missing: ${missing.join(', ')} (use value null when the document does not say).`]
            : []),
          ...(unknown.length > 0 ? [`Unknown: ${unknown.join(', ')}.`] : []),
        ].join('\n')
      );
    }
    if (kind.id === 'purchase_contract' || kind.id === 'sales_contract') {
      const problems = contractDraftProblems((name) => input.fields[name]?.value);
      if (problems.length > 0) {
        throw new ToolError(
          `fields: the contract fields cannot be read as written. Fix these and call again (formats are in list_document_kinds):\n${problems.join('\n')}`
        );
      }
    }
    if (kind.id === 'provisional_invoice' || kind.id === 'final_invoice') {
      const weightProblems = invoiceWeightProblems((name) => input.fields[name]?.value);
      if (weightProblems.length > 0) {
        throw new ToolError(
          `fields: the weight fields cannot be read as written. Fix these and call again (formats are in list_document_kinds):\n${weightProblems.join('\n')}`
        );
      }
      const blDate = blDateProblem(input.fields.blDate?.value);
      if (blDate) {
        throw new ToolError(
          `fields: the shipment references cannot be read as written. Fix this and call again:\n${blDate}`
        );
      }
      const problems = invoiceMoneyProblems((name) => input.fields[name]?.value);
      if (problems.length > 0) {
        throw new ToolError(
          `fields: the invoice money lines cannot be read as written. Fix these and call again (formats are in list_document_kinds):\n${problems.join('\n')}`
        );
      }
      for (const name of MONEY_FIELDS) {
        const field = input.fields[name];
        if (field?.value) field.value = normaliseMoneyValue(name, field.value);
      }
    }
    if (input.documentId) await requireOpenDocument(ctx.tenant, input.documentId);
    else if (!input.fileName) throw new ToolError('fileName: give the name of the PDF');
    const draft = await createClaudeDraft(
      ctx.tenant,
      kind,
      input.fileName ?? '',
      input.fields,
      input.documentId
    ).catch((error: unknown) => {
      if (error instanceof DraftRereadError) throw new ToolError(error.message);
      throw error;
    });
    const refs = referencesFromDraft(kind.id, draft.fields);
    const links = refs ? await proposeLinks(ctx.tenant, refs) : null;
    return {
      draftId: draft.id,
      kind: kind.id,
      fileName: draft.filename,
      url: urls(ctx.baseUrl).draft(draft.id),
      links,
      ...(links?.status === 'ask' && links.asking === 'partner'
        ? { partners: await partnerChoices(ctx.tenant) }
        : {}),
      version: draft.version,
      ...(draft.version > 1
        ? {
            changes: draft.changes.map((c) => ({
              field: c.field,
              oldValue: c.oldValue,
              newValue: c.newValue,
              status: c.applied ? 'applied' : 'kept_hand_edit_until_accepted',
            })),
          }
        : {}),
      pdfAttached: input.documentId !== undefined,
      next:
        draft.version > 1
          ? 'Tell the person this is reading version ' +
            draft.version +
            ' of the same draft: they open the link to see old and new values side by side and accept the changes; values they edited by hand stay unless they accept the new one. Nothing is created until they confirm.'
          : input.documentId
            ? 'Tell the person to open the link, check the values and confirm: the PDF they uploaded is already attached. Nothing is created until they confirm.'
            : 'Tell the person to open the link, check the values, attach the PDF and confirm. Nothing is created until they confirm.',
    };
  },
});
