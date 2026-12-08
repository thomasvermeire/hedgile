/**
 * The user confirms what Laimon read: the object is created with the F9 modules from the values the user
 * checked (never from Laimon's draft alone), the PDF is attached to it and the confirmation is recorded in
 * the audit trail with what Laimon read, what the user changed and where the document was linked.
 *   purchase_contract                              -> contract
 *   proforma_invoice / final_invoice               -> provisional / final invoice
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
import { getPartner } from '../partners/partners.server.js';
import { parseCoaLots } from '../quality/coa-lots.js';
import { registerCertificate } from '../quality/certificate-intake.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { claimDraft, finishDraft, releaseDraft, type ClaimedDraft } from './drafts.server.js';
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
    const input = {
      ...entered,
      direction: 'purchase',
      externalNumber: entered.externalNumber ?? draft.fields.contractNumber?.value ?? null,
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
        changedFields: changedFields(draft, input, { externalNumber: 'contractNumber' }),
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
 * A proforma or final invoice. The user checked the link Laimon proposed and entered the metal lines;
 * the invoice is computed by the invoice module. What Laimon read of the totals is compared with it.
 */
export function confirmInvoiceDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
) {
  return confirmWith(tenant, draftId, ['proforma_invoice', 'final_invoice'], async (draft) => {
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
    const proposedSettles = proposal?.status === 'proposed' ? (proposal.settles?.id ?? null) : null;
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
  });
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
