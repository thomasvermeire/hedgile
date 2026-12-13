import { z } from 'zod';
import {
  certificateOfAnalysisKindInfo,
  certificateOfInspectionKindInfo,
  companyKindInfo,
  finalInvoiceKindInfo,
  proformaInvoiceKindInfo,
  purchaseContractKindInfo,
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
export const CONTRACT_READING_RULES = [
  'Reading conventions: every value is read from the document; the examples in these rules show the format only and are never copied.',
  'Our contract number (ourReference) is the buyer\u2019s reference (printed as YOUR REFERENCE NO); their reference (theirReference) is the seller\u2019s own number (printed as SALES CONTRACT NO). Keep them apart.',
  'Dates are ISO (YYYY-MM-DD), months YYYY-MM. When the document gives a delivery month only, the delivery date is the 15th of that month. The end date is the latest date in the contract (usually the end of the last quotational period).',
  'Quantity (quantity: number and unit, e.g. "355 mt") with its basis: wet_product (WMT), dry_product (DMT) or contained_metal (then give the element in quantityBasisElement). tolerancePct is the plus/minus tolerance as a number; toleranceOption says who may use it (buyer or seller).',
  'provisionalPct is the share paid on the provisional invoice as a number; paymentDaysProvisional and paymentDaysFinal are whole days.',
  'charges: one line per charge, "name | unit cost | unit basis | currency", numbers plain (no thousands separators); the unit cost is negative when it is deducted from the value and positive when it is added to it, e.g. "Treatment | -35 | WMT | USD".',
  'pricingLines: one line per pricing line, "reference | kind | payable % | QP rule | n days | M+ | month or event". reference is the metal reference as the contract names it; kind is final or provisional; QP rule is spot, first_n_business_days, month_average or fixed_month; leave n days, M+ and the last part empty when they do not apply; the last part is a month (YYYY-MM) or an event (holding_title_certificate or delivery). Give a final line for each metal; a provisional line only when the contract has one.',
  'contractualAnalysis: one line per element the contract limits, "element | min % | max %" (leave a limit empty when there is none); moisture is H2O.',
  'penalties: the impurity (deleterious element) penalty clause, one line per row of its table, "elements | unit | free limit | step | rate per step | currency | rate basis | rejection limit | pro rata | cap". elements is the element symbol, or a sum written with + (Pb+Zn) when the limit is on the sum; unit is %, ppm or g/dmt as the table states the limits; free limit is the content up to which nothing is charged; step and rate per step are the "US$ 3.00 per 0.10% above" part (step 0.10, rate 3.00); currency is the three-letter code; rate basis is dmt or wmt (per dmt of product = dmt); rejection limit is the content above which the buyer may reject (empty when there is none); pro rata is yes only when the contract says a part of a step is charged pro rata; cap is a maximum penalty (empty when none). Plain numbers, no thousands separators or units, e.g. "As | % | 0.20 | 0.10 | 3.00 | USD | dmt | 0.50 | no |". Leave the field empty when the contract has no penalty clause.',
].join(' ');

export const purchaseContractKind: ExtractionKind = {
  ...documentKind(purchaseContractKindInfo, 'purchase contract'),
  instructions: `Read the purchase contract. ${DOCUMENT_RULES} ${CONTRACT_READING_RULES}`,
};
export const proformaInvoiceKind = documentKind(proformaInvoiceKindInfo, 'proforma invoice');
export const certificateOfInspectionKind = documentKind(
  certificateOfInspectionKindInfo,
  'certificate of inspection'
);
export const certificateOfAnalysisKind = documentKind(
  certificateOfAnalysisKindInfo,
  'certificate of analysis'
);
export const finalInvoiceKind = documentKind(finalInvoiceKindInfo, 'final invoice');

export const serverExtractionKinds: Record<string, ExtractionKind> = {
  [companyKind.id]: companyKind,
  [purchaseContractKind.id]: purchaseContractKind,
  [proformaInvoiceKind.id]: proformaInvoiceKind,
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
