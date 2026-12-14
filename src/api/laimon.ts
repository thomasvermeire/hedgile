import Anthropic from '@anthropic-ai/sdk';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  chat,
  claudeExtractor,
  LaimonDeclinedError,
  LaimonUnavailableError,
} from '../laimon/claude.server.js';
import {
  attachDraftFile,
  confirmCompanyDraft,
  createDraft,
  discardDraft,
  listDraftedDocuments,
  listUnreadDocuments,
  getDocumentStatus,
  uploadDocument,
  UNREAD_KIND,
  DraftClosedError,
  DraftFileMissingError,
  getDraft,
  InvalidDocumentError,
  RereadUnavailableError,
  readDraftFile,
  rereadWithLaimon,
} from '../laimon/drafts.server.js';
import { extractionKinds } from '../laimon/kinds.js';
import {
  acceptReadingFields,
  editDraftFields,
  getComparison,
  listReadings,
  ReadingError,
} from '../laimon/readings.server.js';
import { serverExtractionKinds } from '../laimon/kinds.server.js';
import { ruleOffersFor } from '../reading-rules/offers.server.js';
import { readingRuleInput } from '../reading-rules/rules.js';
import {
  activeRulesFor,
  addReadingRule,
  draftVendor,
  rulesById,
} from '../reading-rules/rules.server.js';
import { referencesFromDraft } from '../linking/draft-references.js';
import { partnerChoices, proposeLinks } from '../linking/linking.server.js';
import { guardedWrite, postingDateOf } from '../deliveries/api-support.js';
import { badRequest } from '../server/http.js';
import {
  confirmCertificateDraft,
  confirmContractDraft,
  confirmInvoiceDraft,
  ContractConfirmNotSavedError,
  confirmSalesContractDraft,
  type Confirmed,
} from '../laimon/confirm.server.js';
import { explainCause, isTechnicalFailure } from '../notices/notices.js';
import type { Tenant } from '../tenancy/tenant.js';
import { companyInput } from '../master-data/companies.js';
import { confirmProvisionalInvoiceDraft } from '../laimon/confirm-invoice.server.js';
import { confirmPartnerProposal, matchPartner } from '../laimon/partner-match.server.js';
import { partnerInput, partnerRoleSchema } from '../partners/partners.js';
import { parseJson, parseQuery } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

const chatBody = z.object({
  page: z.string().max(300).default('/'),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) }))
    .min(1)
    .max(30)
    .refine(
      (m) => m[0]?.role === 'user' && m[m.length - 1]?.role === 'user',
      'Must start and end with the user'
    ),
});

function laimonDeps(c: Context<AppEnv>) {
  return { config: c.var.config, fetch: c.var.deps.fetch };
}

/** Domain and upstream errors become JSON answers; anything else is left to the app's onError. */
function laimonError(c: Context<AppEnv>, error: unknown, what: string): Response {
  if (error instanceof LaimonUnavailableError) return c.json({ error: error.message }, 503);
  if (error instanceof LaimonDeclinedError) return c.json({ error: error.message }, 422);
  if (error instanceof InvalidDocumentError) {
    return c.json({ error: 'invalid', issues: { file: error.message } }, 400);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return c.json({ error: 'Laimon is busy, try again in a minute' }, 429);
  }
  if (error instanceof Anthropic.APIError) {
    c.var.logger.error(`Laimon ${what} failed`, { status: error.status, message: error.message });
    return c.json({ error: `Laimon could not ${what} right now` }, 502);
  }
  throw error;
}

api.post('/chat', async (c) => {
  const body = chatBody.parse(await c.req.json().catch(() => null));
  try {
    const reply = await chat(laimonDeps(c), body.messages, {
      organisation: c.var.tenant.organisationName,
      page: body.page,
    });
    return c.json({ reply });
  } catch (error) {
    return laimonError(c, error, 'answer');
  }
});

/** Upload a PDF (multipart `file`, `kind`); Laimon reads it into a draft the user then checks. */
api.post('/extract', async (c) => {
  if (!c.var.config.ANTHROPIC_API_KEY) {
    return c.json({ error: new LaimonUnavailableError().message }, 503);
  }
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  const kind = serverExtractionKinds[String(form?.get('kind') ?? 'company')];
  if (!(file instanceof File) || !kind) {
    return c.json(
      { error: 'invalid', issues: { file: 'Attach a PDF and choose what to read from it' } },
      400
    );
  }
  try {
    const draftId = await createDraft(
      c.var.tenant,
      c.env.ATTACHMENTS,
      claudeExtractor(laimonDeps(c)),
      kind,
      file
    );
    return c.json({ draftId, draftUrl: `/laimon/drafts/${draftId}` }, 201);
  } catch (error) {
    return laimonError(c, error, 'read this document');
  }
});

api.get('/drafts/:id', async (c) => {
  const draft = await getDraft(c.var.tenant, c.req.param('id'));
  const laimonAvailable = Boolean(c.var.config.ANTHROPIC_API_KEY);
  if (draft?.kind === UNREAD_KIND) {
    return c.json({
      draft,
      kindLabel: 'Uploaded document, not read yet',
      fieldLabels: {},
      readings: [],
      comparison: null,
      rules: [],
      fieldRules: {},
      vendor: null,
      laimonAvailable,
    });
  }
  const kind = draft ? extractionKinds[draft.kind] : undefined;
  if (!draft || !kind) return c.json({ error: 'not_found' }, 404);
  const tenant = c.var.tenant;
  const [readings, comparison, vendor] = await Promise.all([
    listReadings(tenant, draft.id),
    getComparison(tenant, draft.id),
    draftVendor(tenant, draft.kind, draft.fields),
  ]);
  const ruleIds = Object.values(draft.fields).flatMap((f) => (f.ruleId ? [f.ruleId] : []));
  const [rules, shaping] = await Promise.all([
    activeRulesFor(tenant, draft.kind, vendor?.id ?? null),
    rulesById(tenant, ruleIds),
  ]);
  // Which rule shaped each value, as the text of that rule (also when it was turned off since).
  const fieldRules = Object.fromEntries(
    Object.entries(draft.fields).flatMap(([name, f]) => {
      const rule = f.ruleId ? shaping[f.ruleId] : undefined;
      return rule ? [[name, { id: rule.id, instruction: rule.instruction }]] : [];
    })
  );
  return c.json({
    draft,
    kindLabel: kind.label,
    fieldLabels: kind.fields,
    readings,
    comparison,
    rules,
    fieldRules,
    vendor,
    laimonAvailable,
  });
});

const teachBody = z.object({
  rules: z
    .array(
      z.object({
        instruction: readingRuleInput.shape.instruction,
        example: readingRuleInput.shape.example,
        partnerId: readingRuleInput.shape.partnerId,
      })
    )
    .min(1)
    .max(20),
});

/**
 * Teach from the draft page (any member): the confirmed wording of one or more reading rules, saved for
 * this draft's kind with the draft as their source document.
 */
api.post('/drafts/:id/rules', async (c) => {
  const draft = await getDraft(c.var.tenant, c.req.param('id'));
  if (!draft || draft.kind === UNREAD_KIND) return c.json({ error: 'not_found' }, 404);
  const { rules } = await parseJson(c, teachBody);
  const added = await guardedWrite(async () => {
    const saved = [];
    for (const rule of rules) {
      saved.push(
        await addReadingRule(c.var.tenant, { ...rule, kind: draft.kind, sourceDraftId: draft.id })
      );
    }
    return saved;
  });
  return c.json({ rules: added }, 201);
});

/** The values changed by hand against the reading, each with a proposed rule (writes nothing). */
api.get('/drafts/:id/rule-offers', async (c) => {
  const draft = await getDraft(c.var.tenant, c.req.param('id'));
  if (!draft) return c.json({ error: 'not_found' }, 404);
  return c.json({ offers: await ruleOffersFor(c.var.tenant, draft.id) });
});

/**
 * Re-read with the current rules. With Laimon configured the stored PDF is read again here, with the rules
 * in the prompt, and saved as a new reading version; without it the answer is the sentence to ask Claude,
 * and the comparison shows on the draft page when Claude's reading arrives.
 */
api.post('/drafts/:id/reread', async (c) => {
  const draft = await getDraft(c.var.tenant, c.req.param('id'));
  if (!draft) return c.json({ error: 'not_found' }, 404);
  if (draft.status !== 'draft') {
    return c.json({ error: 'invalid', issues: { form: new DraftClosedError().message } }, 400);
  }
  if (!c.var.config.ANTHROPIC_API_KEY) {
    return c.json({
      mode: 'claude',
      sentence: `Read document ${draft.id} in Hedgile again with the current rules.`,
    });
  }
  try {
    const done = await rereadWithLaimon(
      c.var.tenant,
      c.env.ATTACHMENTS,
      claudeExtractor(laimonDeps(c)),
      serverExtractionKinds,
      draft.id
    );
    return c.json({ mode: 'laimon', version: done.version, changed: done.changes.length });
  } catch (error) {
    if (error instanceof RereadUnavailableError) badRequest('form', error.message);
    return laimonError(c, error, 'read this document again');
  }
});

const editBody = z.object({
  values: z.record(z.string(), z.string().max(2000).nullable()),
});

/** The person corrects values on the draft by hand; a new reading never overwrites them unasked. */
api.post('/drafts/:id/fields', async (c) => {
  const { values } = await parseJson(c, editBody);
  try {
    const changed = await editDraftFields(c.var.tenant, c.req.param('id'), values);
    return c.json({ changed });
  } catch (error) {
    if (error instanceof ReadingError) {
      return c.json({ error: 'invalid', issues: { form: error.message } }, 400);
    }
    throw error;
  }
});

const acceptBody = z
  .object({ fields: z.array(z.string().min(1)).min(1).optional(), all: z.literal(true).optional() })
  .refine((b) => (b.fields === undefined) !== (b.all === undefined), {
    message: 'Give fields (the ones to accept) or all: true',
  });

/** Accept the new value of changed fields of the latest reading (one, several or all). */
api.post('/drafts/:id/accept', async (c) => {
  const body = await parseJson(c, acceptBody);
  try {
    const accepted = await acceptReadingFields(
      c.var.tenant,
      c.req.param('id'),
      body.all ? 'all' : (body.fields ?? [])
    );
    return c.json({ accepted });
  } catch (error) {
    if (error instanceof ReadingError) {
      return c.json({ error: 'invalid', issues: { form: error.message } }, 400);
    }
    throw error;
  }
});

/**
 * For the New document page, newest first: `documents` were uploaded and still wait for Claude; `drafted`
 * were read into a draft that waits to be checked and confirmed (the page links each to its draft page).
 */
api.get('/documents', async (c) => {
  const tenant = c.var.tenant;
  const [documents, drafted] = await Promise.all([
    listUnreadDocuments(tenant),
    listDraftedDocuments(tenant),
  ]);
  const row = (d: (typeof documents)[number]) => ({
    id: d.id,
    filename: d.filename,
    size: d.size,
    uploadedBy: d.uploadedBy,
    uploadedByYou: d.userId === tenant.userId,
    uploadedAt: d.uploadedAt,
  });
  return c.json({
    documents: documents.map(row),
    drafted: drafted.map((d) => ({
      ...row(d),
      kind: d.kind,
      kindLabel: extractionKinds[d.kind]?.label ?? d.kind,
      hasFile: d.r2Key !== null,
    })),
  });
});

/** Where one uploaded document stands (the New document page polls it until the draft is closed). */
api.get('/documents/:id', async (c) => {
  const status = await getDocumentStatus(c.var.tenant, c.req.param('id'));
  if (!status) return c.json({ error: 'not_found' }, 404);
  return c.json(status);
});

/**
 * New document: the person uploads a PDF once (multipart `file`). It is stored unread; Claude fetches it
 * through the connector (list_documents, get_document) and drafts it. Needs no Anthropic key.
 */
api.post('/documents', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return c.json({ error: 'invalid', issues: { file: 'Choose a PDF to upload' } }, 400);
  }
  try {
    const document = await uploadDocument(c.var.tenant, c.env.ATTACHMENTS, file);
    return c.json({ id: document.id, filename: document.filename }, 201);
  } catch (error) {
    return laimonError(c, error, 'store this document');
  }
});

/** The stored PDF of a draft, shown in the browser (View PDF); 404 for another organisation's draft. */
api.get('/drafts/:id/file', async (c) => {
  const found = await readDraftFile(c.var.tenant, c.env.ATTACHMENTS, c.req.param('id'));
  if (!found) return c.json({ error: 'not_found' }, 404);
  return new Response(found.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${found.filename.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/**
 * The person drops or browses the PDF of a draft (multipart `file`): needed before a draft made through
 * Claude can be confirmed. Works without an Anthropic key, only while the draft is open.
 *
 * Replacing the PDF of a draft that was already read reads the new PDF too, so the values match the file
 * that goes with the record: with Laimon at once (the next reading version, hand edits kept, as a re-read);
 * without it `reread` is the sentence to ask Claude. When Laimon fails, the new PDF stays attached and
 * `reread` says so; the person can use Re-read later.
 */
api.post('/drafts/:id/file', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return c.json({ error: 'invalid', issues: { file: 'Choose a PDF to attach' } }, 400);
  }
  const draftId = c.req.param('id');
  let attached: Awaited<ReturnType<typeof attachDraftFile>>;
  try {
    attached = await attachDraftFile(c.var.tenant, c.env.ATTACHMENTS, draftId, file);
    if (!attached) return c.json({ error: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof DraftClosedError) {
      return c.json({ error: 'invalid', issues: { file: error.message } }, 400);
    }
    return laimonError(c, error, 'attach this file');
  }
  const answer = { ok: true, replaced: attached.replaced };
  if (!attached.needsReading) return c.json({ ...answer, reread: null });
  if (!c.var.config.ANTHROPIC_API_KEY) {
    return c.json({
      ...answer,
      reread: {
        mode: 'claude',
        sentence: `Read document ${draftId} in Hedgile again: its PDF was replaced.`,
      },
    });
  }
  try {
    const done = await rereadWithLaimon(
      c.var.tenant,
      c.env.ATTACHMENTS,
      claudeExtractor(laimonDeps(c)),
      serverExtractionKinds,
      draftId
    );
    return c.json({
      ...answer,
      reread: { mode: 'laimon', version: done.version, changed: done.changes.length },
    });
  } catch (error) {
    c.var.logger.error('Laimon could not read a replaced PDF', {
      draftId,
      message: error instanceof Error ? error.message : String(error),
    });
    return c.json({
      ...answer,
      reread: {
        mode: 'failed',
        error: 'The new PDF is attached, but Laimon could not read it. Use Re-read to try again.',
      },
    });
  }
});

const documentConfirmers: Record<
  string,
  (
    t: Tenant,
    draftId: string,
    raw: unknown,
    postingDate: string
  ) => Promise<Confirmed & { details: Record<string, unknown>; alreadyConfirmed?: boolean }>
> = {
  purchase_contract: confirmContractDraft,
  sales_contract: confirmSalesContractDraft,
  proforma_invoice: confirmInvoiceDraft,
  provisional_invoice: confirmProvisionalInvoiceDraft,
  final_invoice: confirmInvoiceDraft,
  certificate_of_inspection: confirmCertificateDraft,
  certificate_of_analysis: confirmCertificateDraft,
};

/** Where the user lands after confirming: the contract the object belongs to (a sales contract on the sales side). */
function redirectOf(kind: string, done: Confirmed): string {
  const side = kind === 'sales_contract' ? 'sales' : 'purchasing';
  return `/process/${side}/contracts/${done.contractId}`;
}

const linkAnswers = z.object({
  partnerId: z.string().min(1).optional(),
  contractId: z.string().min(1).optional(),
  deliveryId: z.string().min(1).optional(),
  settlesInvoiceId: z.string().min(1).optional(),
});

/**
 * Where Laimon would link the document of a draft: a proposal with its reasons, or the question it asks
 * (with the open contracts and deliveries to choose from). The query carries the user's answers.
 * Reads only: nothing is linked until the draft is confirmed.
 */
api.get('/drafts/:id/links', async (c) => {
  const draft = await getDraft(c.var.tenant, c.req.param('id'));
  const refs = draft ? referencesFromDraft(draft.kind, draft.fields) : null;
  if (!draft || !refs) return c.json({ error: 'not_found' }, 404);
  const answers = parseQuery(c, linkAnswers);
  const result = await proposeLinks(c.var.tenant, { ...refs, ...answers });
  return c.json({
    result,
    ...(result.status === 'ask' && result.asking === 'partner'
      ? { partners: await partnerChoices(c.var.tenant) }
      : {}),
  });
});

/**
 * The user checked the values: create the object from them. The body depends on the kind of the draft:
 * a company (the company form), a contract (the contract form, vendor chosen), an invoice (the invoice
 * form with the confirmed contract, delivery and, for a final invoice, the provisional invoice it settles)
 * or a certificate (the delivery, issuer, dates and for an analysis the quality stage).
 */
api.post('/drafts/:id/confirm', async (c) => {
  const draftId = c.req.param('id');
  const draft = await getDraft(c.var.tenant, draftId);
  if (!draft) return c.json({ error: 'not_found' }, 404);
  const raw = await c.req.json().catch(() => null);
  try {
    if (draft.kind === 'company') {
      const input = companyInput.parse(raw);
      const id = await confirmCompanyDraft(c.var.tenant, draftId, input);
      return c.json(
        {
          id,
          redirectTo: '/master-data/companies',
          ruleOffers: (await ruleOffersFor(c.var.tenant, draftId)).length,
        },
        201
      );
    }
    const confirm = documentConfirmers[draft.kind];
    if (!confirm) return c.json({ error: 'not_found' }, 404);
    const postingDate = await postingDateOf(c.var.tenant, raw);
    const done = await guardedWrite(() => confirm(c.var.tenant, draftId, raw, postingDate));
    // Hand edits against the reading that can be taught as rules: the draft page offers them next. Only a
    // count for the page: when it cannot be read, the confirm (already saved) still answers.
    let ruleOffers = 0;
    try {
      ruleOffers = (await ruleOffersFor(c.var.tenant, draftId)).length;
    } catch (error) {
      c.var.logger.warn('Rule offers not read after a confirm', {
        draftId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return c.json(
      {
        id: done.objectId,
        objectType: done.objectType,
        created: done.created,
        ...(done.details.matchesDocument ? { matchesDocument: done.details.matchesDocument } : {}),
        redirectTo: redirectOf(draft.kind, done),
        ruleOffers,
        // Confirmed before (a second click, or a retry after a lost answer): this is its contract.
        ...(done.alreadyConfirmed ? { alreadyConfirmed: true } : {}),
      },
      done.alreadyConfirmed ? 200 : 201
    );
  } catch (error) {
    if (error instanceof DraftClosedError) {
      return c.json({ error: 'invalid', issues: { form: error.message } }, 400);
    }
    if (error instanceof DraftFileMissingError) {
      return c.json({ error: 'invalid', issues: { file: error.message } }, 400);
    }
    if (error instanceof ContractConfirmNotSavedError) {
      // All or nothing (bug 6b1f1132): say that nothing was saved, so the person confirms again.
      c.var.logger.error('Draft not confirmed, nothing saved', {
        draftId,
        kind: draft.kind,
        error: error.message,
      });
      return c.json(
        {
          error: 'internal',
          message: isTechnicalFailure(error.message)
            ? explainCause(error.message, { nothingSaved: true })
            : 'Hedgile could not confirm this draft. Nothing was saved: the draft is still open, so you can confirm it again. The cause is in the Worker log (wrangler tail).',
        },
        500
      );
    }
    throw error;
  }
});

const partnerMatchBody = z.object({
  role: partnerRoleSchema,
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(500).nullish(),
  country: z.string().trim().max(60).nullish(),
});

/** Link the partner Laimon read from a document to master data, or get a proposal. Writes nothing. */
api.post('/partner-match', async (c) => {
  const { role, ...extracted } = await parseJson(c, partnerMatchBody);
  return c.json(await matchPartner(c.var.tenant, role, extracted));
});

// A proposal comes back from partner-match with null for what the document did not say.
const confirmBody = z.preprocess(
  (body) =>
    body && typeof body === 'object'
      ? Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null))
      : body,
  partnerInput.extend({ role: partnerRoleSchema })
);

/** The user confirmed a proposed partner: only now is it created. */
api.post('/partner-proposals/confirm', async (c) => {
  const { role, ...input } = await parseJson(c, confirmBody);
  return c.json({ id: await confirmPartnerProposal(c.var.tenant, role, input) }, 201);
});

api.post('/drafts/:id/discard', async (c) => {
  const done = await discardDraft(c.var.tenant, c.env.ATTACHMENTS, c.req.param('id'));
  if (!done) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

export default api;
