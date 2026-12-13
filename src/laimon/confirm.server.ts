/**
 * The user confirms what Laimon read: the object is created with the F9 modules from the values the user
 * checked (never from Laimon's draft alone), the PDF is attached to it and the confirmation is recorded in
 * the audit trail with what Laimon read, what the user changed and where the document was linked.
 *   purchase_contract                              -> contract
 *   proforma_invoice / provisional_invoice / final_invoice -> provisional / final invoice
 *   certificate_of_inspection / _of_analysis       -> inspection lot, analyses, certificates
 * The partner of a contract comes from `matchPartner` (the user confirms or creates it first).
 */
import { z } from 'zod';
import { FieldInputError } from '../contracts/input-error.js';
import { createContract } from '../contracts/contracts.server.js';
import { getDelivery } from '../deliveries/deliveries.server.js';
import { createInvoice, getInvoice } from '../invoices/invoices.server.js';
import { invoiceInput } from '../invoices/invoices.js';
import { referencesFromDraft } from '../linking/draft-references.js';
import { proposeLinks } from '../linking/linking.server.js';
import { defaultQualityFromTypicalAnalysis } from '../master-data/materials.server.js';
import { getReference } from '../master-data/references.server.js';
import { getPartner } from '../partners/partners.server.js';
import { parseCoaLots } from '../quality/coa-lots.js';
import { registerCertificate } from '../quality/certificate-intake.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { claimDraft, finishDraft, releaseDraft, type ClaimedDraft } from './drafts.server.js';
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

/** Each metal of the pricing lines needs a final line; a provisional line is optional. */
async function requireFinalLines(tenant: Tenant, pricing: unknown): Promise<void> {
  const lines = Array.isArray(pricing) ? (pricing as Record<string, unknown>[]) : [];
  const rows: { metal: string; kind: string }[] = [];
  for (const line of lines) {
    const reference =
      typeof line.metalReferenceId === 'string'
        ? await getReference(tenant, line.metalReferenceId)
        : null;
    // An unknown reference is reported by the contract module on its own line.
    if (reference) {
      rows.push({
        metal: reference.metal,
        kind: line.kind === 'provisional' ? 'provisional' : 'final',
      });
    }
  }
  const missing = metalsWithoutFinal(rows);
  if (missing.length > 0) throw new FieldInputError('items.0.pricing', finalLineMessage(missing));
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

/** A purchase contract: the vendor is a partner of the organisation, checked against what Laimon matched. */
export function confirmContractDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
) {
  return confirmWith(tenant, draftId, ['purchase_contract'], async (draft) => {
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
    await requireFinalLines(tenant, first.pricing);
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
    const id = await createContract(tenant, input, postingDate);
    return {
      confirmed: {
        objectType: 'contract',
        objectId: id,
        contractId: id,
        created: [{ objectType: 'contract', objectId: id }],
      },
      details: {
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
