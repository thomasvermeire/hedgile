/**
 * The user confirms what Laimon read: the object is created with the F9 modules from the values the user
 * checked (never from Laimon's draft alone), the PDF is attached to it and the confirmation is recorded in
 * the audit trail with what Laimon read, what the user changed and where the document was linked.
 *   purchase_contract                              -> contract
 *   proforma_invoice / provisional_invoice / final_invoice -> provisional / final invoice
 *   certificate_of_inspection / _of_analysis       -> inspection lot, analyses, certificates
 * The partner of a contract comes from `matchPartner` (the user confirms or creates it first).
 */
import { z, ZodError } from 'zod';
import type { QpRule } from '../contracts/contracts.js';
import { FieldInputError } from '../contracts/input-error.js';
import {
  createContract,
  planContractCreation,
  type PlannedContract,
} from '../contracts/contracts.server.js';
import {
  newContractCallOffStatements,
  syncAutomaticCallOffs,
} from '../deliveries/auto-call-off.server.js';
import {
  hedgeContract,
  planNewContractHedging,
  type NewContractHedging,
} from '../hedging/contract-sync.server.js';
import { errorMessage } from '../notices/notices.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import type { Unit } from '../units/units.js';
import { getDelivery } from '../deliveries/deliveries.server.js';
import { createInvoice, getInvoice } from '../invoices/invoices.server.js';
import { invoiceInput } from '../invoices/invoices.js';
import { referencesFromDraft } from '../linking/draft-references.js';
import { proposeLinks } from '../linking/linking.server.js';
import { defaultQualityFromTypicalAnalysis } from '../master-data/materials.server.js';
import type { MetalReferenceRow } from '../master-data/references.server.js';
import { getPartner } from '../partners/partners.server.js';
import { parseCoaLots } from '../quality/coa-lots.js';
import { registerCertificate } from '../quality/certificate-intake.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  claimDraft,
  claimDraftStatement,
  DraftClosedError,
  DraftFileMissingError,
  finishDraft,
  finishDraftStatements,
  releaseDraft,
  type ClaimedDraft,
} from './drafts.server.js';
import {
  chargeCodes,
  elementSymbol,
  finalLineMessage,
  metalsWithoutFinal,
} from './contract-draft.js';
import { matchPartner } from './partner-match.server.js';

export interface Confirmed {
  objectType: 'contract' | 'invoice' | 'delivery';
  objectId: string;
  /** The contract the object belongs to (its overview is where the user lands). */
  contractId: string;
  /** Everything that was created, in order. */
  created: { objectType: string; objectId: string }[];
}

const body = z.record(z.string(), z.unknown());

/** What the user typed, field by field, against what Laimon read. */
function changedFields(
  draft: ClaimedDraft,
  entered: Record<string, unknown>,
  names: Record<string, string>
): string[] {
  return Object.entries(names)
    .filter(([field, draftField]) => {
      const value = entered[field];
      const read = draft.fields[draftField]?.value ?? null;
      return (value == null || value === '' ? null : String(value)) !== read;
    })
    .map(([field]) => field);
}

/** Create under a claimed draft; give the draft back if creating fails. */
async function confirmWith(
  tenant: Tenant,
  draftId: string,
  kinds: readonly string[],
  work: (draft: ClaimedDraft) => Promise<{ confirmed: Confirmed; details: Record<string, unknown> }>
): Promise<Confirmed & { details: Record<string, unknown> }> {
  const draft = await claimDraft(tenant, draftId, kinds);
  let done: Awaited<ReturnType<typeof work>>;
  try {
    done = await work(draft);
  } catch (error) {
    await releaseDraft(tenant, draftId);
    throw error;
  }
  await finishDraft(
    tenant,
    draft,
    { objectType: done.confirmed.objectType, objectId: done.confirmed.objectId },
    done.confirmed.created,
    done.details
  );
  return { ...done.confirmed, details: done.details };
}

/**
 * Each metal of the pricing lines needs a final line; a provisional line is optional. Returns the references
 * it read (this organisation's), so the contract module does not read them again.
 */
async function requireFinalLines(
  tenant: Tenant,
  pricing: unknown
): Promise<Map<string, MetalReferenceRow>> {
  const lines = Array.isArray(pricing) ? (pricing as Record<string, unknown>[]) : [];
  const ids = lines
    .map((line) => line.metalReferenceId)
    .filter((id): id is string => typeof id === 'string');
  // One read for every reference (each database call is a Worker subrequest).
  const references = new Map(
    ids.length === 0
      ? []
      : (
          await tenant.db.query<MetalReferenceRow>(
            `SELECT id, metal, name, source FROM metal_references
              WHERE organisation_id = $1 AND id = ANY($2::text[])`,
            [tenant.organisationId, [...new Set(ids)]]
          )
        ).map((r) => [r.id, r])
  );
  const rows: { metal: string; kind: string }[] = [];
  for (const line of lines) {
    const metal =
      typeof line.metalReferenceId === 'string'
        ? references.get(line.metalReferenceId)?.metal
        : undefined;
    // An unknown reference is reported by the contract module on its own line.
    if (metal) {
      rows.push({ metal, kind: line.kind === 'provisional' ? 'provisional' : 'final' });
    }
  }
  const missing = metalsWithoutFinal(rows);
  if (missing.length > 0) throw new FieldInputError('items.0.pricing', finalLineMessage(missing));
  return references;
}

/**
 * The draft's charge lines as contract charges. The draft reads a deduction as a negative unit cost
 * (-80 USD/WMT) and an addition as a positive one; the contract stores the cost as a positive number
 * with its direction, deduct or add (see src/contracts/charges.ts). Unit basis: WMT, DMT, or lb of a
 * payable metal ('lb Ni', 'lb payable Ni'). Another basis or another currency than the contract's is
 * refused on its line instead of being stored wrongly.
 */
export function chargesToContract(raw: unknown, currency: string) {
  const lines = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const codes = chargeCodes(lines.map((l) => text(l.name)));
  return lines.map((line, n) => {
    const name = text(line.name);
    const cost = text(line.unitCost);
    const basisText = text(line.unitBasis) || 'WMT';
    const lineCurrency = text(line.currency).toUpperCase();
    if (!name) throw new FieldInputError(`charges.${n}.name`, 'Enter the name of the charge');
    if (!/^[-+]?\d+(\.\d+)?$/.test(cost)) {
      throw new FieldInputError(`charges.${n}.unitCost`, 'Enter the unit cost as a number');
    }
    const basis = chargeBasisOf(basisText);
    if (!basis) {
      throw new FieldInputError(
        `charges.${n}.unitBasis`,
        'Use WMT, DMT or lb of a payable metal (for example lb Ni)'
      );
    }
    if (lineCurrency && currency && lineCurrency !== currency) {
      throw new FieldInputError(
        `charges.${n}.currency`,
        `Charges are in the contract currency (${currency})`
      );
    }
    return {
      code: codes[n],
      description: name,
      // the draft reads a deduction as a negative cost, an addition as a positive one; the
      // contract keeps the cost positive with its direction
      amountPerWmt: cost.replace(/^[-+]/, ''),
      direction: Number(cost) > 0 ? ('add' as const) : ('deduct' as const),
      unitBasis: basis.unitBasis,
      element: basis.element,
      ...(currency ? { currency } : {}),
    };
  });
}

/** 'WMT' / 'DMT' / 'lb Ni' / 'lb payable Ni' -> the contract's charge basis; null when it is none of them. */
export function chargeBasisOf(
  text: string
): { unitBasis: 'wmt' | 'dmt' | 'payable_lb'; element: string | null } | null {
  const t = text.trim();
  if (/^wmt$/i.test(t)) return { unitBasis: 'wmt', element: null };
  if (/^dmt$/i.test(t)) return { unitBasis: 'dmt', element: null };
  const lb = /^lbs?(?:\s+payable)?\s+([A-Za-z]{1,2})$/i.exec(t);
  if (lb?.[1]) {
    const el = lb[1];
    return { unitBasis: 'payable_lb', element: el[0]!.toUpperCase() + el.slice(1).toLowerCase() };
  }
  return null;
}

/** The material's typical analysis with the contract's min / max laid over it (the typical value stays). */
async function qualityWithLimits(tenant: Tenant, materialId: unknown, analysis: unknown[]) {
  const typical =
    typeof materialId === 'string'
      ? ((await defaultQualityFromTypicalAnalysis(tenant, materialId))?.lines ?? [])
      : [];
  const limits = new Map<string, { min: string; max: string; value: string }>();
  for (const row of analysis as Record<string, unknown>[]) {
    const element = typeof row.element === 'string' ? elementSymbol(row.element) : '';
    if (!element) continue;
    if (limits.has(element)) {
      throw new FieldInputError(
        'analysis',
        `${element} has more than one analysis line: one per element`
      );
    }
    limits.set(element, {
      min: typeof row.min === 'string' ? row.min : '',
      max: typeof row.max === 'string' ? row.max : '',
      value: typeof row.value === 'string' ? row.value : '',
    });
  }
  const lines = typical.map((line) => {
    const limit = limits.get(line.element);
    limits.delete(line.element);
    return limit
      ? {
          ...line,
          minPct: limit.min || null,
          maxPct: limit.max || null,
          contractualPct: limit.value || null,
        }
      : { ...line, minPct: null, maxPct: null, contractualPct: null };
  });
  // An element with limits but no typical value: its typical value is not known, the nearer limit stands in
  for (const [element, limit] of limits) {
    lines.push({
      element,
      percentage: limit.min || limit.max || '0',
      basis: element === 'H2O' ? 'NWW' : 'NDW',
      minPct: limit.min || null,
      maxPct: limit.max || null,
      contractualPct: limit.value || null,
    });
  }
  return lines;
}

/**
 * Confirming a contract draft did not finish (bug 6b1f1132): it is all or nothing, so nothing was saved and
 * the draft is still open. The message is the cause's; the API words it for the person (`explainCause`
 * with `nothingSaved`).
 */
export class ContractConfirmNotSavedError extends Error {
  constructor(cause: unknown) {
    super(errorMessage(cause), { cause });
    this.name = 'ContractConfirmNotSavedError';
  }
}

/** A hedging line the confirm cannot make: the confirm fails as a whole, on the pricing lines. */
export function hedgingLinesMessage(
  skipped: ReadonlyArray<{ label?: string; reason: string }>
): string {
  const lines = skipped.map((s) => {
    const label = s.label ? `${s.label[0]!.toUpperCase()}${s.label.slice(1)}` : 'A';
    return `${label} pricing line: no hedging lines can be made (${s.reason}).`;
  });
  return `${lines.join(' ')} Nothing was saved: correct the pricing line and confirm again.`;
}

interface ContractDraftRow extends Omit<ClaimedDraft, 'r2Key' | 'contentType' | 'size'> {
  r2Key: string | null;
  contentType: string | null;
  size: number | null;
  status: string;
  objectId: string | null;
  createdAt: string;
}

const isFieldError = (error: unknown) =>
  error instanceof FieldInputError ||
  error instanceof DraftClosedError ||
  error instanceof DraftFileMissingError ||
  error instanceof ZodError;

/** A decimal as Postgres `trim_scale` gives it back: '355.000' -> '355'. */
const trimScale = (value: string): string =>
  value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;

/**
 * A purchase contract: the vendor is a partner of the organisation, checked against what Laimon matched.
 *
 * All or nothing (bug 6b1f1132): everything is read first, then ONE atomic batch writes the claim of the
 * draft, the contract with its items, quality, charges, conditions and pricing lines, the automatic call-off
 * of a spot contract, the hedging lines, the PDF attachment and the `laimon.confirmed` audit row. A failure
 * anywhere leaves nothing saved and the draft open (`ContractConfirmNotSavedError`); a hedging line that
 * cannot be made fails the confirm with a message on the pricing lines (it is not a notice here). Confirming
 * twice makes one contract: a draft already linked answers with its contract (`alreadyConfirmed`), and a
 * draft the earlier confirm left half saved (contract written, draft not linked) is linked to that contract.
 * Only the value snapshot runs after the batch; it never fails the confirm.
 */
export async function confirmContractDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
): Promise<Confirmed & { details: Record<string, unknown>; alreadyConfirmed?: boolean }> {
  try {
    return await confirmContract(tenant, draftId, rawInput, postingDate);
  } catch (error) {
    if (isFieldError(error) || error instanceof ContractConfirmNotSavedError) throw error;
    throw new ContractConfirmNotSavedError(error);
  }
}

async function confirmContract(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
): Promise<Confirmed & { details: Record<string, unknown>; alreadyConfirmed?: boolean }> {
  const org = tenant.organisationId;
  const found = await tenant.db.first<ContractDraftRow>(
    `SELECT id, kind, r2_key AS "r2Key", filename, content_type AS "contentType", size, fields, status,
            object_id AS "objectId", created_at AS "createdAt"
       FROM extraction_drafts WHERE organisation_id = $1 AND id = $2 AND kind = 'purchase_contract'`,
    [org, draftId]
  );
  if (!found || found.status === 'discarded') throw new DraftClosedError();
  if (found.status === 'confirmed' && found.objectId) return alreadyConfirmed(found.objectId);
  if (found.r2Key === null || found.contentType === null || found.size === null) {
    throw new DraftFileMissingError();
  }
  const draft: ClaimedDraft = {
    id: found.id,
    kind: found.kind,
    r2Key: found.r2Key,
    filename: found.filename,
    contentType: found.contentType,
    size: found.size,
    fields: found.fields,
  };

  const entered = body.parse(rawInput);
  const partner =
    typeof entered.partnerId === 'string' ? await getPartner(tenant, entered.partnerId) : null;
  if (!partner || partner.role !== 'vendor') {
    throw new FieldInputError('partnerId', 'Choose one of your vendors');
  }
  const vendor = draft.fields.vendor?.value;
  const match = vendor ? await matchPartner(tenant, 'vendor', { name: vendor }) : null;
  const read = (name: string): string | null => draft.fields[name]?.value?.trim() || null;
  const { analysis, charges, penalties, ...rest } = entered;
  const currency = typeof rest.currency === 'string' ? rest.currency.toUpperCase() : '';
  const items = Array.isArray(rest.items) ? rest.items : [];
  const first = (items[0] ?? {}) as Record<string, unknown>;
  const references = await requireFinalLines(tenant, first.pricing);
  const input = {
    ...rest,
    direction: 'purchase',
    ourReference: rest.ourReference ?? read('ourReference') ?? null,
    externalNumber:
      rest.externalNumber ??
      read('theirReference') ??
      (read('ourReference') ? null : read('contractNumber')),
    charges: chargesToContract(charges, currency),
    ...(Array.isArray(penalties) ? { penalties } : {}),
    items: [
      {
        ...first,
        ...(Array.isArray(analysis) && analysis.length > 0
          ? { quality: await qualityWithLimits(tenant, first.materialId, analysis) }
          : {}),
      },
      ...items.slice(1),
    ],
  };
  const details = {
    changedFields: changedFields(draft, input, {
      ourReference: 'ourReference',
      externalNumber: draft.fields.theirReference ? 'theirReference' : 'contractNumber',
      startDate: 'startDate',
      endDate: 'endDate',
      deliveryDate: 'deliveryDate',
      contractType: 'contractType',
      expectedDeliveryMonth: 'expectedDeliveryMonth',
      expectedShipmentMonth: 'expectedShipmentMonth',
      incoterm: 'incoterm',
      incotermPlace: 'incotermPlace',
      provisionalPct: 'provisionalPct',
      paymentDaysProvisional: 'paymentDaysProvisional',
      paymentDaysFinal: 'paymentDaysFinal',
    }),
    partner: {
      chosenPartnerId: partner.id,
      matched: match?.status ?? null,
      matchedPartnerId: match?.status === 'matched' ? match.partner.id : null,
    },
  };

  // One read: the contract an earlier, half-saved confirm of this draft already wrote (same vendor and
  // numbers, written after the draft, linked to no draft), and the number a new contract gets.
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const lookup = await tenant.db.first<{ existingId: string | null; number: string }>(
    `SELECT (SELECT c.id FROM contracts c
              WHERE c.organisation_id = $1 AND c.direction = 'purchase' AND c.partner_id = $2
                AND c.our_reference IS NOT DISTINCT FROM $3 AND c.external_number IS NOT DISTINCT FROM $4
                AND c.system_date >= $5
                AND NOT EXISTS (SELECT 1 FROM extraction_drafts d
                                 WHERE d.organisation_id = c.organisation_id AND d.object_id = c.id)
              ORDER BY c.system_date, c.number LIMIT 1) AS "existingId",
            'PC' || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0') AS number
       FROM contracts WHERE organisation_id = $1 AND direction = 'purchase'`,
    [org, partner.id, text(input.ourReference), text(input.externalNumber), found.createdAt]
  );
  if (lookup?.existingId) {
    return linkHalfSaved(tenant, draft, lookup.existingId, rest.contractType, details);
  }

  const planned = await planContractCreation(tenant, input, postingDate, {
    number: lookup?.number ?? 'PC000001',
    known: { partner, references },
  });
  const id = planned.id;
  const created = [{ objectType: 'contract', objectId: id }];
  const hedging = await planNewContractHedging(tenant, hedgingPlan(planned, postingDate));
  if (hedging.skipped.length > 0) {
    throw new FieldInputError('items.0.pricing', hedgingLinesMessage(hedging.skipped));
  }
  const p = planned.input;
  const statements = [
    claimDraftStatement(tenant, draftId, id),
    ...planned.statements,
    ...newContractCallOffStatements(tenant, {
      id,
      number: lookup?.number ?? 'PC000001',
      contractType: p.contractType,
      callOffDate: p.deliveryDate ?? p.startDate,
      postingDate,
      items: planned.items.map((item) => ({
        itemId: item.itemId,
        lineNo: item.lineNo,
        quantity: trimScale(item.input.quantity),
        unit: item.input.unit,
        basis: item.input.quantityBasis ?? null,
        element: item.input.quantityBasisElement ?? null,
      })),
    }),
    ...hedging.statements,
    ...finishDraftStatements(
      tenant,
      draft,
      { objectType: 'contract', objectId: id },
      created,
      details
    ),
  ];
  try {
    await tenant.db.batch(statements);
  } catch (error) {
    // Nothing was written. A second confirmation that got there first is not a failure (AC3).
    const now = await tenant.db
      .first<{ status: string; objectId: string | null }>(
        `SELECT status, object_id AS "objectId" FROM extraction_drafts WHERE organisation_id = $1 AND id = $2`,
        [org, draftId]
      )
      .catch(() => null);
    if (now?.status === 'confirmed' && now.objectId) return alreadyConfirmed(now.objectId);
    throw new ContractConfirmNotSavedError(error);
  }
  await snapshotAfter(tenant, id, {
    event: 'contracting',
    objectType: 'contract',
    objectId: id,
    eventDate: postingDate,
  });
  return { objectType: 'contract', objectId: id, contractId: id, created, details };
}

/** The draft is already linked to its contract: answer with that contract, create nothing. */
function alreadyConfirmed(contractId: string) {
  return {
    objectType: 'contract' as const,
    objectId: contractId,
    contractId,
    created: [],
    details: {},
    alreadyConfirmed: true,
  };
}

/**
 * A draft whose contract an earlier confirm wrote without linking the draft (bug 6b1f1132): the draft is
 * linked to it with its PDF and audit row in one batch, no second contract is made. The hedging lines and
 * call-off it may lack are then synced as after any contract save (a notice when a line cannot be made).
 */
async function linkHalfSaved(
  tenant: Tenant,
  draft: ClaimedDraft,
  contractId: string,
  contractType: unknown,
  details: Record<string, unknown>
) {
  await tenant.db.batch([
    claimDraftStatement(tenant, draft.id, contractId),
    ...finishDraftStatements(tenant, draft, { objectType: 'contract', objectId: contractId }, [], {
      ...details,
      linkedToExisting: true,
    }),
  ]);
  await hedgeContract(tenant, contractId);
  await syncAutomaticCallOffs(
    tenant,
    contractId,
    typeof contractType === 'string' ? contractType : null
  );
  return {
    objectType: 'contract' as const,
    objectId: contractId,
    contractId,
    created: [],
    details: { ...details, linkedToExisting: true },
  };
}

/** The contract being confirmed, as the hedging engine reads a saved one. */
function hedgingPlan(planned: PlannedContract, postingDate: string): NewContractHedging {
  const { input, items, id } = planned;
  const lines = items
    .flatMap((item) =>
      item.conditions.map((c) => ({
        lineNo: item.lineNo,
        line: {
          id: c.lineId,
          itemId: item.itemId,
          metal: c.metal,
          kind: c.kind,
          quantity: trimScale(c.quantity),
          unit: c.unit as Unit,
          qpEvent: c.qpEvent,
          qpRule: c.qpRule,
          basis: item.input.quantityBasis ?? null,
          basisElement: item.input.quantityBasisElement ?? null,
          row: {
            id: c.lineId,
            contractId: id,
            itemId: item.itemId,
            metal: c.metal,
            referenceId: c.metalReferenceId,
            referenceName: c.referenceName,
            market: c.market,
            qpRule: c.qpRule as QpRule,
            qpN: c.qpN,
            qpOffset: c.qpOffset,
            qpMonth: c.qpMonth,
            qpEvent: c.qpEvent,
            postingDate,
            kind: c.kind,
            qpEstimated: false,
            qpStart: null,
            qpEnd: null,
            quantityKg: null,
          },
        },
      }))
    )
    // the order the sync reads them in: item line number, metal, kind
    .sort(
      (a, b) =>
        a.lineNo - b.lineNo ||
        compareText(a.line.metal, b.line.metal) ||
        compareText(a.line.kind, b.line.kind)
    )
    .map((l) => l.line);
  return {
    contract: {
      startDate: input.startDate,
      deliveryDate: input.deliveryDate ?? null,
      holdingTitleDate: input.holdingTitleDate ?? null,
      expectedDeliveryMonth: input.expectedDeliveryMonth ?? null,
    },
    lines,
    quality: new Map(items.map((item) => [item.itemId, item.quality])),
  };
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const sameAmount = (a: string | null | undefined, b: string): boolean => {
  const clean = (v: string) => {
    const t = v.replace(/[,\s]/g, '');
    return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t;
  };
  return a != null && clean(a) === clean(b);
};

/**
 * A proforma, provisional or final invoice (the first two make a provisional invoice). The user checked the link Laimon proposed and entered the metal lines;
 * the invoice is computed by the invoice module. What Laimon read of the totals is compared with it.
 */
export function confirmInvoiceDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
) {
  return confirmWith(
    tenant,
    draftId,
    ['proforma_invoice', 'provisional_invoice', 'final_invoice'],
    async (draft) => {
      const final = draft.kind === 'final_invoice';
      const entered = body.parse(rawInput);
      const input = invoiceInput.parse({
        ...entered,
        kind: final ? 'final' : 'provisional',
        externalNumber: entered.externalNumber ?? draft.fields.invoiceNumber?.value ?? null,
      });
      const refs = referencesFromDraft(draft.kind, draft.fields);
      const proposal = refs ? await proposeLinks(tenant, refs) : null;
      const id = await createInvoice(tenant, input, postingDate);
      const invoice = await getInvoice(tenant, id);
      const proposedContract = proposal?.status === 'proposed' ? proposal.contract.id : null;
      const proposedDelivery =
        proposal?.status === 'proposed' ? (proposal.delivery?.id ?? null) : null;
      const proposedSettles =
        proposal?.status === 'proposed' ? (proposal.settles?.id ?? null) : null;
      return {
        confirmed: {
          objectType: 'invoice',
          objectId: id,
          contractId: invoice?.contractId ?? input.contractId,
          created: [{ objectType: 'invoice', objectId: id }],
        },
        details: {
          changedFields: changedFields(draft, input, { externalNumber: 'invoiceNumber' }),
          link: {
            laimon: {
              status: proposal?.status ?? null,
              contractId: proposedContract,
              deliveryId: proposedDelivery,
              settlesInvoiceId: proposedSettles,
              reasons: proposal?.reasons ?? [],
            },
            confirmed: {
              contractId: invoice?.contractId ?? input.contractId,
              deliveryId: invoice?.deliveryId ?? null,
              settlesInvoiceId: invoice?.settlesInvoiceId ?? null,
            },
            agreed:
              proposedContract === invoice?.contractId &&
              proposedDelivery === (invoice?.deliveryId ?? null) &&
              (!final || proposedSettles === (invoice?.settlesInvoiceId ?? null)),
          },
          matchesDocument: {
            total: sameAmount(draft.fields.totalAmount?.value, invoice?.total ?? ''),
            amountDue: sameAmount(draft.fields.amountDue?.value, invoice?.amountDue ?? ''),
          },
        },
      };
    }
  );
}

/** A certificate of inspection or of analysis against the delivery the user confirmed. */
export function confirmCertificateDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
) {
  return confirmWith(
    tenant,
    draftId,
    ['certificate_of_inspection', 'certificate_of_analysis'],
    async (draft) => {
      const coa = draft.kind === 'certificate_of_analysis';
      const entered = body.parse(rawInput);
      const read = parseCoaLots(draft.fields.lots?.value);
      const input = {
        ...entered,
        kind: coa ? 'COA' : 'COI',
        certificateNumber: entered.certificateNumber ?? draft.fields.certificateNumber?.value,
        inspectionNumber: entered.inspectionNumber ?? draft.fields.inspectionNumber?.value ?? null,
        ...(coa ? { lots: entered.lots ?? read.lots } : {}),
      };
      const refs = referencesFromDraft(draft.kind, draft.fields);
      const proposal = refs ? await proposeLinks(tenant, refs) : null;
      const done = await registerCertificate(tenant, input, postingDate);
      const deliveryId = typeof entered.deliveryId === 'string' ? entered.deliveryId : '';
      const created = [
        ...(done.inspectionCreated
          ? [{ objectType: 'inspection_lot', objectId: done.inspectionLotId }]
          : []),
        ...done.analysisIds.map((objectId) => ({ objectType: 'analysis', objectId })),
        ...done.certificateIds.map((objectId) => ({ objectType: 'certificate', objectId })),
      ];
      return {
        confirmed: {
          objectType: 'delivery',
          objectId: deliveryId,
          contractId: (await getDelivery(tenant, deliveryId))?.contractId ?? '',
          created,
        },
        details: {
          changedFields: changedFields(draft, input, {
            certificateNumber: 'certificateNumber',
            inspectionNumber: 'inspectionNumber',
          }),
          inspectionLotId: done.inspectionLotId,
          unreadableLines: read.unreadable,
          link: {
            laimon: {
              status: proposal?.status ?? null,
              deliveryId: proposal?.delivery?.id ?? null,
              reasons: proposal?.reasons ?? [],
            },
            confirmed: { deliveryId },
            agreed: proposal?.status === 'proposed' && proposal.delivery?.id === deliveryId,
          },
        },
      };
    }
  );
}

/**
 * A sales contract (kind `sales_contract`): the same terms as a purchase contract draft, made with a
 * CUSTOMER of the organisation and created with direction `sales` (numbered SC000001). On a sale our
 * contract number is the seller's own number and their reference the buyer's purchase order.
 */
export function confirmSalesContractDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
) {
  return confirmWith(tenant, draftId, ['sales_contract'], async (draft) => {
    const entered = body.parse(rawInput);
    const partner =
      typeof entered.partnerId === 'string' ? await getPartner(tenant, entered.partnerId) : null;
    if (!partner || partner.role !== 'customer') {
      throw new FieldInputError('partnerId', 'Choose one of your customers');
    }
    const customer = draft.fields.customer?.value;
    const match = customer ? await matchPartner(tenant, 'customer', { name: customer }) : null;
    const read = (name: string): string | null => draft.fields[name]?.value?.trim() || null;
    const { analysis, charges, penalties, ...rest } = entered;
    const currency = typeof rest.currency === 'string' ? rest.currency.toUpperCase() : '';
    const items = Array.isArray(rest.items) ? rest.items : [];
    const first = (items[0] ?? {}) as Record<string, unknown>;
    await requireFinalLines(tenant, first.pricing);
    const input = {
      ...rest,
      direction: 'sales',
      ourReference: rest.ourReference ?? read('ourReference') ?? null,
      externalNumber:
        rest.externalNumber ??
        read('theirReference') ??
        (read('ourReference') ? null : read('contractNumber')),
      charges: chargesToContract(charges, currency),
      ...(Array.isArray(penalties) ? { penalties } : {}),
      items: [
        {
          ...first,
          ...(Array.isArray(analysis) && analysis.length > 0
            ? { quality: await qualityWithLimits(tenant, first.materialId, analysis) }
            : {}),
        },
        ...items.slice(1),
      ],
    };
    const id = await createContract(tenant, input, postingDate);
    return {
      confirmed: {
        objectType: 'contract',
        objectId: id,
        contractId: id,
        created: [{ objectType: 'contract', objectId: id }],
      },
      details: {
        direction: 'sales',
        changedFields: changedFields(draft, input, {
          ourReference: 'ourReference',
          externalNumber: draft.fields.theirReference ? 'theirReference' : 'contractNumber',
          startDate: 'startDate',
          endDate: 'endDate',
          deliveryDate: 'deliveryDate',
          contractType: 'contractType',
          expectedDeliveryMonth: 'expectedDeliveryMonth',
          expectedShipmentMonth: 'expectedShipmentMonth',
          incoterm: 'incoterm',
          incotermPlace: 'incotermPlace',
          provisionalPct: 'provisionalPct',
          paymentDaysProvisional: 'paymentDaysProvisional',
          paymentDaysFinal: 'paymentDaysFinal',
        }),
        partner: {
          chosenPartnerId: partner.id,
          matched: match?.status ?? null,
          matchedPartnerId: match?.status === 'matched' ? match.partner.id : null,
        },
      },
    };
  });
}
