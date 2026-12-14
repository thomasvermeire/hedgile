import { z } from 'zod';
import { INVOICE_WEIGHT_READING_RULES } from './invoice-draft-weights.js';
import { SHIPMENT_REFERENCE_READING_RULES } from '../deliveries/references.js';
import {
  certificateOfAnalysisKindInfo,
  certificateOfInspectionKindInfo,
  companyKindInfo,
  finalInvoiceKindInfo,
  proformaInvoiceKindInfo,
  provisionalInvoiceKindInfo,
  purchaseContractKindInfo,
  salesContractKindInfo,
  type DraftFields,
  type ExtractedField,
  type ExtractionKindInfo,
} from './kinds.js';

export const extractedField = z.object({
  value: z.string().nullable(),
  confidence: z.number(),
  evidence: z.string().nullable(),
  /** The id of the reading rule that shaped the value, when one did. */
  ruleId: z.string().nullish(),
  /** The 1-based page of the PDF the evidence is on. */
  page: z.number().int().positive().nullish(),
});

export interface ExtractionKind extends ExtractionKindInfo {
  instructions: string;
  schema: z.ZodObject<Record<string, typeof extractedField>>;
}

export const companyKind: ExtractionKind = {
  ...companyKindInfo,
  instructions:
    'Read the company that issued the document, or the counterparty it is addressed to when the issuer is the reader. country is the ISO 3166-1 alpha-2 code of the company address.',
  schema: z.object({
    name: extractedField,
    country: extractedField,
    vatNumber: extractedField,
    address: extractedField,
  }),
};

export const DOCUMENT_RULES =
  'Copy every figure exactly as printed (keep the thousands separators and decimals); never round, convert or calculate. Currency is the ISO code.';

function documentKind(info: ExtractionKindInfo, what: string): ExtractionKind {
  return {
    ...info,
    instructions: `Read the ${what}. ${DOCUMENT_RULES}`,
    schema: z.object(Object.fromEntries(Object.keys(info.fields).map((f) => [f, extractedField]))),
  };
}

/**
 * How a purchase contract is read (returned by list_document_kinds). The line formats are the ones of
 * `contract-draft.ts`; the conventions below are the owner's.
 */
const READING_CONVENTIONS =
  'Reading conventions: every value is read from the document; the examples in these rules show the format only and are never copied.';

/**
 * The contract terms both contract kinds read the same way (dates, type, quantity, payment, charges,
 * pricing lines, delivery terms and origin, analysis, penalties).
 */
const CONTRACT_TERM_RULES = [
  'Dates are ISO (YYYY-MM-DD), months YYYY-MM. When the document gives a delivery month only, the delivery date is the 15th of that month. The end date is the latest date in the contract (usually the end of the last quotational period).',
  'contractType: spot when the contract is one delivery or one shipment period with no call-off clause; term when it has call-offs or several shipments over a period. When the contract does not make it clear, leave contractType empty (null) (value null, low confidence) and say in its evidence that the contract does not make it clear: never guess.',
  'Quantity (quantity: number and unit, e.g. "355 mt") with its basis: wet_product (WMT), dry_product (DMT) or contained_metal (then give the element in quantityBasisElement). tolerancePct is the plus/minus tolerance as a number; toleranceOption says who may use it (buyer or seller).',
  'provisionalPct is the share paid on the provisional invoice as a number; paymentDaysProvisional and paymentDaysFinal are whole days.',
  'charges: one line per charge, "name | unit cost | unit basis | currency", numbers plain (no thousands separators); the unit cost is negative when it is deducted from the value and positive when it is added to it, e.g. "Treatment | -35 | WMT | USD".',
  'pricingLines: one line per pricing line, "reference | kind | payable % | QP rule | n days | M+ | month or event". reference is the metal reference as the contract names it; kind is final or provisional; QP rule is spot, first_n_business_days, month_average or fixed_month; leave n days, M+ and the last part empty when they do not apply; the last part is a month (YYYY-MM) or an event (holding_title_certificate or delivery). A QP counted from an event keeps the event as the last part, with M+ (0 = the event month, 1 = the month after), never the event\u2019s month; the month the contract gives for the event goes in expectedDeliveryMonth, from which Hedgile estimates the QP until the event date is recorded. A month as the last part is the average of that one month (fixed). Give a final line for each metal; a provisional line only when the contract has one.',
  'Delivery terms: incoterm is the Incoterms rule (EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU or DDP) and incotermPlace the named place exactly as printed, both taken from the delivery or shipment terms clause; incotermVersion is 2020 or 2010 only when the clause names it, else leave it empty. originCountry is the country of origin as printed, taken from the material or origin clause. Read each from the contract itself; leave it empty when the contract does not state it.',
  'contractualAnalysis: one line per element the contract limits, "element | min % | max % | value %" (leave a part empty when there is none; value is the figure the contract guarantees or calls typical for the element, never a limit repeated); moisture is H2O.',
  'penalties: the impurity (deleterious element) penalty clause, one line per row of its table, "elements | unit | free limit | step | rate per step | currency | rate basis | rejection limit | pro rata | cap". elements is the element symbol, or a sum written with + (Pb+Zn) when the limit is on the sum; unit is %, ppm or g/dmt as the table states the limits; free limit is the content up to which nothing is charged; step and rate per step are the "US$ 3.00 per 0.10% above" part (step 0.10, rate 3.00); currency is the three-letter code; rate basis is dmt or wmt (per dmt of product = dmt); rejection limit is the content above which the buyer may reject (empty when there is none); pro rata is yes only when the contract says a part of a step is charged pro rata; cap is a maximum penalty (empty when none). Plain numbers, no thousands separators or units, e.g. "As | % | 0.20 | 0.10 | 3.00 | USD | dmt | 0.50 | no |". Leave the field empty when the contract has no penalty clause.',
];

export const CONTRACT_READING_RULES = [
  READING_CONVENTIONS,
  'Our contract number (ourReference) is the buyer\u2019s reference (printed as YOUR REFERENCE NO); their reference (theirReference) is the seller\u2019s own number (printed as SALES CONTRACT NO). Keep them apart.',
  ...CONTRACT_TERM_RULES,
].join(' ');

/**
 * How a sales contract is read: the same terms as a purchase contract, with the parties the other way
 * round. We are the seller: the counterparty is the buyer (our customer).
 */
export const SALES_CONTRACT_READING_RULES = [
  READING_CONVENTIONS,
  'This is a sales contract: we are the seller and the counterparty is the buyer, our customer. customer is the buyer\u2019s name and customerAddress its address as printed; seller is our own company as printed.',
  'Our contract number (ourReference) is the seller\u2019s own number, the number of this sales contract (often printed as SALES CONTRACT NO or CONTRACT NO); their reference (theirReference) is the buyer\u2019s purchase order or contract number (often printed as YOUR REFERENCE NO, PO NO or BUYER REFERENCE). Keep them apart.',
  ...CONTRACT_TERM_RULES,
].join(' ');

export const purchaseContractKind: ExtractionKind = {
  ...documentKind(purchaseContractKindInfo, 'purchase contract'),
  instructions: `Read the purchase contract. ${DOCUMENT_RULES} ${CONTRACT_READING_RULES}`,
};

export const salesContractKind: ExtractionKind = {
  ...documentKind(salesContractKindInfo, 'sales contract'),
  instructions: `Read the sales contract. ${DOCUMENT_RULES} ${SALES_CONTRACT_READING_RULES}`,
};
/** A document titled PROVISIONAL INVOICE is a provisional_invoice, never a proforma_invoice. */
export const PROVISIONAL_TITLE_RULE =
  'A document titled PROVISIONAL INVOICE is a provisional_invoice, never a proforma_invoice; proforma_invoice is only for a document titled PROFORMA INVOICE.';

export const PROVISIONAL_READING_RULES = [
  PROVISIONAL_TITLE_RULE,
  'Read every header field as printed; the examples here show the format only and are never copied. Dates (invoiceDate, dueDate) are ISO (YYYY-MM-DD); pricingMonth is the month the price is set in, YYYY-MM.',
  'billTo is the buyer the invoice is addressed to and attention the person named after "Attn" or "Attention"; incoterm is the delivery terms with the place, e.g. "FOB Port of Prony Bay, New Caledonia"; countryOfOrigin is the country of origin of the product.',
  'contractNumber is the contract number exactly as printed and contractNumberLabel the words it is printed under (e.g. "SALES CONTRACT NO" or "YOUR REFERENCE NO"); the number may be our own reference or the seller\u2019s, Hedgile checks which. paymentReference is the reference to quote when paying, as printed.',
].join(' ');

export const INVOICE_MONEY_RULES = [
  'metalLines: one line per metal price line, "metal | price unit | unit price | payable % | payable amount", e.g. "Ni | $/MT | 8015.00000 | 70.00 | 2062642.65"; the price unit is as printed ($/MT, $/lb), figures plain with no thousands separators and no % sign.',
  'chargeLines: one line per charge or penalty line, "name | unit basis | rate | amount | final", e.g. "Treatment Charge | $/WMT | 35.00000 | -63940.52 |"; the unit basis is as printed ($/WMT, $/DMT, $/lb). An amount printed in brackets is negative: write (146,149.76) as -146149.76 (a leading minus is also fine); remove thousands separators. A line printed with no amount that is settled later (e.g. "Delivery costs (on final invoice)") has an empty amount and the last part "final", e.g. "Delivery costs | | | | final"; otherwise the last part is empty.',
  'totalValue and provisionalAmountDue are amounts as printed (plain decimals, brackets negative); provisionalPct is the provisional percentage as a number. Copy every figure as printed, never calculate one.',
].join(' ');

export const proformaInvoiceKind: ExtractionKind = {
  ...documentKind(proformaInvoiceKindInfo, 'proforma invoice'),
  instructions: `Read the proforma invoice. ${DOCUMENT_RULES} Use this kind only for a document titled PROFORMA INVOICE: a document titled PROVISIONAL INVOICE is a provisional_invoice.`,
};
export const provisionalInvoiceKind: ExtractionKind = {
  ...documentKind(provisionalInvoiceKindInfo, 'provisional invoice'),
  instructions: `Read the provisional invoice. ${DOCUMENT_RULES} ${PROVISIONAL_READING_RULES} ${SHIPMENT_REFERENCE_READING_RULES} ${INVOICE_WEIGHT_READING_RULES} ${INVOICE_MONEY_RULES}`,
};
export const certificateOfInspectionKind = documentKind(
  certificateOfInspectionKindInfo,
  'certificate of inspection'
);
export const certificateOfAnalysisKind = documentKind(
  certificateOfAnalysisKindInfo,
  'certificate of analysis'
);
export const finalInvoiceKind: ExtractionKind = {
  ...documentKind(finalInvoiceKindInfo, 'final invoice'),
  instructions: `Read the final invoice. ${DOCUMENT_RULES} ${SHIPMENT_REFERENCE_READING_RULES} ${INVOICE_WEIGHT_READING_RULES} ${INVOICE_MONEY_RULES}`,
};

export const serverExtractionKinds: Record<string, ExtractionKind> = {
  [companyKind.id]: companyKind,
  [purchaseContractKind.id]: purchaseContractKind,
  [salesContractKind.id]: salesContractKind,
  [proformaInvoiceKind.id]: proformaInvoiceKind,
  [provisionalInvoiceKind.id]: provisionalInvoiceKind,
  [certificateOfInspectionKind.id]: certificateOfInspectionKind,
  [certificateOfAnalysisKind.id]: certificateOfAnalysisKind,
  [finalInvoiceKind.id]: finalInvoiceKind,
};

/** Keep confidence within 0-1 and empty strings as null, whatever the model returned. */
export function normaliseFields(
  kind: ExtractionKindInfo,
  raw: Record<string, ExtractedField>
): DraftFields {
  const out: DraftFields = {};
  for (const name of Object.keys(kind.fields)) {
    const field = raw[name];
    const value = field?.value?.trim() ? field.value.trim() : null;
    const confidence = value === null ? 0 : Math.min(1, Math.max(0, field?.confidence ?? 0));
    const page = field?.page;
    const ruleId = value !== null ? field?.ruleId?.trim() : undefined;
    out[name] = {
      value,
      confidence,
      evidence: field?.evidence?.trim() || null,
      ...(ruleId ? { ruleId } : {}),
      ...(typeof page === 'number' && Number.isInteger(page) && page > 0 ? { page } : {}),
    };
  }
  return out;
}

/** The document kinds Claude can draft through the connector (every kind but the company one). */
export const documentExtractionKinds: ExtractionKind[] = Object.values(
  serverExtractionKinds
).filter((kind) => kind.id !== companyKind.id);
