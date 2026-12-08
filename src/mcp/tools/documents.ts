/**
 * Documents through Claude: the person gives Claude a PDF in claude.ai, Claude reads it itself and
 * passes what it read as a draft (value, confidence, evidence per field). Hedgile then asks the person
 * to check the values, attach the PDF and confirm; Claude never creates the contract, invoice or
 * certificate itself, and no AI key of Hedgile's is involved.
 */
import { z } from 'zod';
import { createClaudeDraft } from '../../laimon/drafts.server.js';
import { DOCUMENT_RULES, documentExtractionKinds } from '../../laimon/kinds.server.js';
import { referencesFromDraft } from '../../linking/draft-references.js';
import { partnerChoices, proposeLinks } from '../../linking/linking.server.js';
import { urls } from '../urls.js';
import { organisationTool, ToolError, userTool } from './types.js';

export const listDocumentKindsTool = userTool({
  name: 'list_document_kinds',
  title: 'List the document kinds Hedgile can read into a draft',
  description:
    'The kinds of document you can put in Hedgile (purchase contract, provisional invoice, final invoice, certificate of inspection, certificate of analysis), with the fields of each (name and label) and the rules for reading them. Call it before create_document_draft, read the PDF yourself, then pass every field.',
  readOnly: true,
  input: z.object({}),
  run: async () => ({
    rules: DOCUMENT_RULES,
    kinds: documentExtractionKinds.map((kind) => ({
      id: kind.id,
      label: kind.label,
      instructions: kind.instructions,
      fields: Object.entries(kind.fields).map(([name, label]) => ({ name, label })),
    })),
  }),
});

const readField = z
  .object({
    value: z.string().nullable().describe('The value exactly as printed, or null when not found.'),
    confidence: z.number().min(0).max(1).describe('0 to 1: how sure you are the value is right.'),
    evidence: z.string().nullable().describe('The passage of the document you read it from.'),
  })
  .strict();

export const createDocumentDraftTool = organisationTool({
  name: 'create_document_draft',
  title: 'Create a draft from a document you read',
  description:
    'Save what you read from a document as a draft for the person to check. kind is an id from list_document_kinds; fileName is the PDF\'s name; fields has every field of the kind: { "<field>": { value: string|null, confidence: 0..1, evidence: string|null } } (null when the document does not say). Nothing but the draft is created: the person opens the returned url, checks the values, attaches the PDF and confirms. Give them the url and the next step; never create the contract, invoice or certificate yourself.',
  readOnly: false,
  input: z.object({
    kind: z.string().trim().min(1),
    fileName: z.string().trim().min(1).max(200).describe("The PDF's file name."),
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
    const draft = await createClaudeDraft(ctx.tenant, kind, input.fileName, input.fields);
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
      next: 'Tell the person to open the link, check the values, attach the PDF and confirm. Nothing is created until they confirm.',
    };
  },
});
