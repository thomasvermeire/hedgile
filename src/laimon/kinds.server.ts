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
  /** The 1-based page of the PDF the evidence is on. */
  page: z.number().int().positive().nullable().optional(),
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

export const purchaseContractKind = documentKind(purchaseContractKindInfo, 'purchase contract');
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
    out[name] = {
      value,
      confidence,
      evidence: field?.evidence?.trim() || null,
      ...(Number.isInteger(page) && page !== undefined && page !== null && page > 0
        ? { page }
        : {}),
    };
  }
  return out;
}

/** The document kinds Claude can draft through the connector (every kind but the company one). */
export const documentExtractionKinds: ExtractionKind[] = Object.values(
  serverExtractionKinds
).filter((kind) => kind.id !== companyKind.id);
