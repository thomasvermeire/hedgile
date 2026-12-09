/**
 * What Laimon can read from a document: the labels shown in the panel and on
 * the summary screen. Safe for the browser; the schemas Laimon fills are in
 * kinds.server.ts. Later modules add kinds (contracts, invoices, CoAs).
 */
export interface ExtractedField {
  value: string | null;
  /** 0-1: how sure Laimon is that the value is right. */
  confidence: number;
  /** The passage of the document it read the value from. */
  evidence: string | null;
  /** True when a person typed this value on the draft; a new reading never overwrites it unasked. */
  edited?: boolean;
  /** The reading rule (`reading_rules.id`) that shaped this value, when one did. */
  ruleId?: string | null;
}

export type DraftFields = Record<string, ExtractedField>;

export interface ExtractionKindInfo {
  id: string;
  label: string;
  /** Field name -> label shown on the summary screen, in display order. */
  fields: Record<string, string>;
}

export const companyKindInfo: ExtractionKindInfo = {
  id: 'company',
  label: 'Company (from a letter, invoice or contract)',
  fields: {
    name: 'Name',
    country: 'Country (two letters)',
    vatNumber: 'VAT number',
    address: 'Address',
  },
};

/** The hackathon specimen documents (H1, H3, H5, H6). Laimon only drafts these; the user confirms. */
export const purchaseContractKindInfo: ExtractionKindInfo = {
  id: 'purchase_contract',
  label: 'Purchase contract (from the vendor)',
  fields: {
    contractNumber: 'Contract number',
    ourReference: "Our contract number (the buyer's reference)",
    externalNumber: "Their reference (the seller's contract number)",
    contractDate: 'Contract date',
    endDate: 'End date of the contract',
    deliveryDate: 'Delivery date',
    vendor: 'Vendor (seller) name',
    vendorAddress: 'Vendor address',
    buyer: 'Buyer name',
    material: 'Material',
    quantity: 'Quantity and unit',
    priceBasis: 'Price basis (reference and formula)',
    pricingPeriod: 'Pricing period',
    currency: 'Currency',
    paymentTerms: 'Payment terms',
    incoterm: 'Incoterm and place',
    deliveryPeriod: 'Delivery period',
  },
};

export const proformaInvoiceKindInfo: ExtractionKindInfo = {
  id: 'proforma_invoice',
  label: 'Proforma invoice',
  fields: {
    invoiceNumber: 'Invoice number',
    invoiceDate: 'Invoice date',
    seller: 'Seller name',
    sellerReference: 'Seller reference (their customer or order number)',
    contractNumber: 'Contract number',
    currency: 'Currency',
    totalAmount: 'Total amount',
    advancePercent: 'Percentage due now',
    amountDue: 'Amount due',
  },
};

export const certificateOfInspectionKindInfo: ExtractionKindInfo = {
  id: 'certificate_of_inspection',
  label: 'Certificate of inspection (weights)',
  fields: {
    certificateNumber: 'Certificate number',
    client: 'Client (who the certificate is issued to)',
    clientReference: 'Client reference (the contract number)',
    inspectionNumber: 'Inspection number',
    lotCount: 'Number of lots',
    billsOfLading: 'Number of bills of lading',
    netWeightWet: 'Net wet weight (kg)',
    moisturePercent: 'Moisture (% H2O)',
    netWeightDry: 'Net dry weight (kg)',
  },
};

export const certificateOfAnalysisKindInfo: ExtractionKindInfo = {
  id: 'certificate_of_analysis',
  label: 'Certificate of analysis (assays)',
  fields: {
    certificateNumber: 'Certificate number',
    client: 'Client (who the certificate is issued to)',
    clientReference: 'Client reference (the contract number)',
    inspectionNumber: 'Inspection number',
    nickelPercent: 'Nickel (% Ni, weighted)',
    cobaltPercent: 'Cobalt (% Co, weighted)',
    lots: 'Per lot: lot number, Ni, Co and impurities, one lot per line',
  },
};

export const finalInvoiceKindInfo: ExtractionKindInfo = {
  id: 'final_invoice',
  label: 'Final invoice',
  fields: {
    invoiceNumber: 'Invoice number',
    seller: 'Seller name',
    contractNumber: 'Contract number',
    provisionalInvoiceNumber: 'Provisional invoice it settles',
    pricePerTonne: 'Price per tonne',
    pricePerPound: 'Price per pound',
    currency: 'Currency',
    totalAmount: 'Total amount',
    amountDue: 'Amount due',
  },
};

export const extractionKinds: Record<string, ExtractionKindInfo> = {
  [companyKindInfo.id]: companyKindInfo,
  [purchaseContractKindInfo.id]: purchaseContractKindInfo,
  [proformaInvoiceKindInfo.id]: proformaInvoiceKindInfo,
  [certificateOfInspectionKindInfo.id]: certificateOfInspectionKindInfo,
  [certificateOfAnalysisKindInfo.id]: certificateOfAnalysisKindInfo,
  [finalInvoiceKindInfo.id]: finalInvoiceKindInfo,
};

export function confidenceLevel(confidence: number): 'high' | 'medium' | 'low' {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}
