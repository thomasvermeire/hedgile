/**
 * What Laimon can read from a document: the labels shown in the panel and on
 * the summary screen. Safe for the browser; the schemas Laimon fills are in
 * kinds.server.ts. Later modules add kinds (contracts, invoices, CoAs).
 */
import { INVOICE_WEIGHT_FIELDS } from './invoice-draft-weights';
import { SHIPMENT_REFERENCE_DRAFT_FIELDS } from '../deliveries/references';

export interface ExtractedField {
  value: string | null;
  /** 0-1: how sure Laimon is that the value is right. */
  confidence: number;
  /** The passage of the document it read the value from. */
  evidence: string | null;
  /** The 1-based page of the PDF the evidence is on; absent or null when not known. */
  page?: number | null;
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
    contractNumber:
      'Contract number as printed (when the document does not say whose number it is)',
    ourReference: 'Our contract number (the buyer\u2019s reference, YOUR REFERENCE NO)',
    theirReference: 'Their reference (the seller\u2019s number, SALES CONTRACT NO)',
    contractDate: 'Contract date',
    vendor: 'Vendor (seller) name',
    vendorAddress: 'Vendor address',
    buyer: 'Buyer name',
    material: 'Material',
    quantity: 'Quantity and unit',
    priceBasis: 'Price basis (reference and formula)',
    pricingPeriod: 'Pricing period',
    currency: 'Currency',
    paymentTerms: 'Payment terms',
    incoterm: 'Incoterm rule (EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU or DDP)',
    incotermPlace: 'Incoterm named place as printed (e.g. a port or city)',
    incotermVersion: 'Incoterms version (2020 or 2010)',
    originCountry: 'Country of origin as printed',
    deliveryPeriod: 'Delivery period',
    startDate: 'Start date (YYYY-MM-DD)',
    endDate: 'End date (YYYY-MM-DD, the latest date in the contract)',
    deliveryDate: 'Delivery date (YYYY-MM-DD)',
    expectedDeliveryMonth: 'Expected delivery month (YYYY-MM)',
    expectedShipmentMonth: 'Expected shipment month (YYYY-MM)',
    contractType: 'Contract type (spot or term; empty when the contract does not make it clear)',
    quantityBasis: 'Quantity basis (wet_product, dry_product or contained_metal)',
    quantityBasisElement: 'Element of the contained metal (e.g. Ni)',
    tolerancePct: 'Quantity tolerance (%)',
    toleranceOption: 'Tolerance option holder (buyer or seller)',
    provisionalPct: 'Provisional payment (% of the value)',
    paymentDaysProvisional: 'Payment days, provisional invoice',
    paymentDaysFinal: 'Payment days, final invoice',
    charges:
      'Charges: name | unit cost (negative when deducted) | unit basis | currency, one per line',
    pricingLines:
      'Pricing lines: reference | final or provisional | payable % | QP rule | n days | M+ | month or event, one per line',
    contractualAnalysis:
      'Contractual analysis: element | min % | max % | value %, one per line (H2O for moisture); the value is the figure the contract guarantees or calls typical, empty when it states none',
    penalties:
      'Impurity penalties: elements | unit (%, ppm or g/dmt) | free limit | step | rate per step | currency | rate basis (dmt or wmt) | rejection limit | pro rata (yes or no) | cap, one per line',
  },
};

/** The fields of a purchase contract that name the parties; a sales contract names them the other way round. */
const PURCHASE_PARTY_FIELDS = new Set([
  'contractNumber',
  'ourReference',
  'theirReference',
  'vendor',
  'vendorAddress',
  'buyer',
]);

/**
 * A sales contract we issue to a customer: the purchase contract's terms (dates, quantity, incoterm and
 * origin, charges, pricing, analysis, penalties) with the parties the other way round. We are the seller,
 * so our contract number is the seller's own number and their reference is the buyer's purchase order.
 */
export const salesContractKindInfo: ExtractionKindInfo = {
  id: 'sales_contract',
  label: 'Sales contract (to the customer)',
  fields: {
    contractNumber:
      'Contract number as printed (when the document does not say whose number it is)',
    ourReference: 'Our contract number (the seller’s own number on our sales contract)',
    theirReference: 'Their reference (the buyer’s purchase order or contract number)',
    contractDate: purchaseContractKindInfo.fields.contractDate!,
    customer: 'Customer (buyer) name',
    customerAddress: 'Customer address',
    seller: 'Seller name (our own company)',
    ...Object.fromEntries(
      Object.entries(purchaseContractKindInfo.fields).filter(
        ([name]) => name !== 'contractDate' && !PURCHASE_PARTY_FIELDS.has(name)
      )
    ),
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

export const provisionalInvoiceKindInfo: ExtractionKindInfo = {
  id: 'provisional_invoice',
  label: 'Provisional invoice (a document titled PROVISIONAL INVOICE)',
  fields: {
    invoiceNumber: 'Invoice number',
    invoiceDate: 'Invoice date (YYYY-MM-DD)',
    dueDate: 'Due date (YYYY-MM-DD)',
    pricingMonth: 'Pricing month (YYYY-MM)',
    seller: 'Seller name',
    billTo: 'Bill to (the buyer)',
    attention: 'Attention (the person the invoice is for)',
    material: 'Product / material',
    countryOfOrigin: 'Country of origin',
    incoterm: 'Delivery terms: incoterm and place',
    contractNumber: 'Contract number as printed',
    contractNumberLabel: 'Label the contract number is printed under (e.g. SALES CONTRACT NO)',
    currency: 'Currency',
    paymentReference: 'Payment reference',
    ...SHIPMENT_REFERENCE_DRAFT_FIELDS,
    ...INVOICE_WEIGHT_FIELDS,
    metalLines:
      'Metal price lines: metal | price unit | unit price | payable % | payable amount, one per line',
    chargeLines:
      'Charge and penalty lines: name | unit basis | rate | amount (negative when deducted) | final when settled on the final invoice, one per line',
    totalValue: 'Total value',
    provisionalPct: 'Provisional % (the share invoiced now)',
    provisionalAmountDue: 'Provisional amount due',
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
    ...SHIPMENT_REFERENCE_DRAFT_FIELDS,
    ...INVOICE_WEIGHT_FIELDS,
    metalLines:
      'Metal price lines: metal | price unit | unit price | payable % | payable amount, one per line',
    chargeLines:
      'Charge and penalty lines: name | unit basis | rate | amount (negative when deducted) | final when settled on the final invoice, one per line',
    totalValue: 'Total value',
    provisionalPct: 'Provisional % (the share invoiced now)',
    provisionalAmountDue: 'Provisional amount due',
  },
};

export const extractionKinds: Record<string, ExtractionKindInfo> = {
  [companyKindInfo.id]: companyKindInfo,
  [purchaseContractKindInfo.id]: purchaseContractKindInfo,
  [salesContractKindInfo.id]: salesContractKindInfo,
  [proformaInvoiceKindInfo.id]: proformaInvoiceKindInfo,
  [provisionalInvoiceKindInfo.id]: provisionalInvoiceKindInfo,
  [certificateOfInspectionKindInfo.id]: certificateOfInspectionKindInfo,
  [certificateOfAnalysisKindInfo.id]: certificateOfAnalysisKindInfo,
  [finalInvoiceKindInfo.id]: finalInvoiceKindInfo,
};

export function confidenceLevel(confidence: number): 'high' | 'medium' | 'low' {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}
