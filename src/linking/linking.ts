/** What the linking service takes and answers (browser-safe; the lookups are in linking.server.ts). */
import type { Partner } from '../partners/partners.js';
import type { ShipmentMatch, ShipmentReferences } from '../deliveries/references.js';

export const linkDocumentKinds = [
  'purchase_contract',
  'proforma_invoice',
  'provisional_invoice',
  'final_invoice',
  'certificate_of_inspection',
  'certificate_of_analysis',
] as const;
export type LinkDocumentKind = (typeof linkDocumentKinds)[number];

/**
 * The references a document prints, as Laimon read them. The `*Id` fields are the user's answers to an
 * earlier question: what the user chose is taken as given and not second-guessed.
 */
export interface LinkReferences {
  kind: LinkDocumentKind;
  /** The vendor or seller named on the document. */
  partnerName?: string | null;
  /** The client the document is addressed to (certificates: our own organisation). */
  clientName?: string | null;
  /** The contract number as printed: the counterparty's (P118317) or ours (PC000001). */
  contractReference?: string | null;
  /** The counterparty's own reference on the document. */
  counterpartyReference?: string | null;
  /** The inspector's number (MM/52651). */
  inspectionNumber?: string | null;
  /** The number of the delivery, when the document names one. */
  deliveryReference?: string | null;
  /** The provisional invoice a final invoice names. */
  settlesReference?: string | null;
  /** The shipment references an invoice prints (B/L number, vessel, shipment number ...). */
  shipment?: Partial<ShipmentReferences> | null;
  /** The user's answers. */
  partnerId?: string | null;
  contractId?: string | null;
  deliveryId?: string | null;
  settlesInvoiceId?: string | null;
}

export interface ContractRef {
  id: string;
  number: string;
  externalNumber: string | null;
  /** Our contract number (the buyer's reference on a purchase), when it is set. */
  ourReference?: string | null;
  counterpartyReference: string | null;
  partnerId: string;
  partnerName: string;
  status: 'open' | 'closed';
}

export interface DeliveryRef {
  id: string;
  number: string;
  contractId: string;
  contractNumber: string;
  deliveryDate: string;
  /** Its shipment references (the server always fills them; optional so older fixtures stay valid). */
  references?: ShipmentReferences;
}

export interface InvoiceRef {
  id: string;
  number: string;
  externalNumber: string | null;
  contractId: string;
  deliveryId: string | null;
  amountDue: string;
  currency: string;
}

export type PartnerResolution =
  | { status: 'matched'; partner: Partner }
  | { status: 'ambiguous'; candidates: Partner[] }
  | { status: 'unknown' };

/** Laimon is sure: the links it proposes, with why. Nothing is written until the user confirms. */
export interface LinkProposal {
  status: 'proposed';
  contract: ContractRef;
  delivery: DeliveryRef | null;
  /** For a final invoice: the provisional invoice it settles. */
  settles: InvoiceRef | null;
  reasons: string[];
  /** How the shipment references the document prints met the contract's open deliveries, when it prints any. */
  shipment?: ShipmentMatch | null;
}

/** Laimon is unsure: what it asks, and what the user can choose from. */
export interface LinkQuestion {
  status: 'ask';
  /** What is asked: the partner, the contract, the delivery or the provisional invoice. */
  asking: 'partner' | 'contract' | 'delivery' | 'provisional_invoice';
  question: string;
  reasons: string[];
  /** What is already settled. */
  contract: ContractRef | null;
  delivery: DeliveryRef | null;
  partner: PartnerResolution;
  openContracts: ContractRef[];
  openDeliveries: DeliveryRef[];
  openProvisionalInvoices: InvoiceRef[];
  /** As on a proposal: none or several deliveries share the printed shipment references. */
  shipment?: ShipmentMatch | null;
}

export type LinkResult = LinkProposal | LinkQuestion;
