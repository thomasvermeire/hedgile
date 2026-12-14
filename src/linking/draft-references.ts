/** The references Laimon read from a document, as the linking service takes them. */
import type { DraftFields } from '../laimon/kinds.js';
import { referencesFromDraftFields } from '../deliveries/references.js';
import { linkDocumentKinds, type LinkDocumentKind, type LinkReferences } from './linking.js';

export function isLinkKind(kind: string): kind is LinkDocumentKind {
  return (linkDocumentKinds as readonly string[]).includes(kind);
}

/** The references of a draft of a linkable kind (null for other kinds, such as a company). */
export function referencesFromDraft(kind: string, fields: DraftFields): LinkReferences | null {
  if (!isLinkKind(kind)) return null;
  const v = (name: string): string | null => fields[name]?.value?.trim() || null;
  switch (kind) {
    case 'purchase_contract':
      return {
        kind,
        partnerName: v('vendor'),
        contractReference: v('ourReference') ?? v('contractNumber') ?? v('theirReference'),
      };
    case 'proforma_invoice':
      return {
        kind,
        partnerName: v('seller'),
        contractReference: v('contractNumber'),
        counterpartyReference: v('sellerReference'),
      };
    case 'provisional_invoice':
      return {
        kind,
        partnerName: v('seller'),
        contractReference: v('contractNumber'),
        shipment: referencesFromDraftFields(fields),
      };
    case 'final_invoice':
      return {
        kind,
        partnerName: v('seller'),
        contractReference: v('contractNumber'),
        settlesReference: v('provisionalInvoiceNumber'),
        shipment: referencesFromDraftFields(fields),
      };
    case 'certificate_of_inspection':
    case 'certificate_of_analysis':
      return {
        kind,
        clientName: v('client'),
        contractReference: v('clientReference'),
        // A certificate of inspection is itself numbered with the inspection number.
        inspectionNumber:
          v('inspectionNumber') ??
          (kind === 'certificate_of_inspection' ? v('certificateNumber') : null),
      };
  }
}
