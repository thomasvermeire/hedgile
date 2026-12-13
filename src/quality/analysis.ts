/** Inspection lots, analyses and certificates as the browser needs them too (data: analysis.server.ts). */
import { z } from 'zod';
import type { ContractualValue } from './contractual.js';
import { analysisBases, type AnalysisBasis } from '../master-data/materials.js';
import { isIsoDate } from '../posting/dates.js';
import { decimalString } from '../units/decimal.js';

/**
 * Which stage decides the quality a lot is valued on: the final analysis (FA) if present,
 * otherwise the provisional analysis (PA), otherwise the contractual analysis (CA, the contract's
 * own table, never an analysis of the lot), otherwise the typical analysis (TA).
 */
export const QUALITY_PRECEDENCE = ['FA', 'PA', 'CA', 'TA'] as const;

/** The code of the stage that wins among the codes that have an analysis; null when none does. */
export function activeStageCode(codesWithAnalysis: readonly string[]): string | null {
  return QUALITY_PRECEDENCE.find((code) => codesWithAnalysis.includes(code)) ?? null;
}

const isoDate = z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');
const optionalId = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const inspectionLotInput = z.object({
  deliveryId: z.string().trim().min(1, 'Choose a delivery'),
  lotId: optionalId,
  inspector: z.string().trim().min(1, 'Enter the inspector').max(120),
  inspectionDate: isoDate,
  /** The inspector's number for this inspection (e.g. MM/52651), printed on its certificates. */
  externalNumber: z
    .union([z.string().trim().max(60), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});
export type InspectionLotInput = z.input<typeof inspectionLotInput>;

export const analysisElementInput = z.object({
  element: z.string().trim().min(1).max(10),
  percentage: decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
    message: 'Enter a percentage between 0 and 100',
  }),
  basis: z.enum(analysisBases),
});

export const analysisInput = z
  .object({
    lotId: z.string().trim().min(1, 'Choose a lot'),
    stageId: z.string().trim().min(1, 'Choose a quality stage'),
    inspectionLotId: optionalId,
    analysisDate: isoDate,
    elements: z.array(analysisElementInput).min(1, 'Enter at least one element').max(40),
  })
  .superRefine((a, ctx) => {
    const symbols = a.elements.map((e) => e.element);
    if (new Set(symbols).size !== symbols.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['elements'],
        message: 'Each element once per analysis',
      });
    }
  });
export type AnalysisInput = z.input<typeof analysisInput>;

export const certificateKinds = ['COA', 'COI'] as const;
export type CertificateKind = (typeof certificateKinds)[number];
export const certificateKindLabels: Record<CertificateKind, string> = {
  COA: 'Certificate of analysis',
  COI: 'Certificate of inspection',
};

export const certificateInput = z.object({
  inspectionLotId: z.string().trim().min(1, 'Choose an inspection lot'),
  lotId: z.string().trim().min(1, 'Choose a lot'),
  analysisId: optionalId,
  kind: z.enum(certificateKinds),
  issuer: z.string().trim().min(1, 'Enter the issuer').max(120),
  issuedDate: isoDate,
  /** The number printed on the certificate. */
  externalNumber: z
    .union([z.string().trim().max(60), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});
export type CertificateInput = z.input<typeof certificateInput>;

export interface InspectionLot {
  id: string;
  contractId: string;
  deliveryId: string;
  deliveryNumber: string;
  lotId: string | null;
  lotNumber: string | null;
  number: string;
  inspector: string;
  inspectionDate: string;
  externalNumber: string | null;
  systemDate: string;
  postingDate: string;
}

export interface AnalysisLine {
  element: string;
  percentage: string;
  basis: AnalysisBasis;
}

export interface Analysis {
  id: string;
  contractId: string;
  lotId: string;
  lotNumber: string;
  stageId: string;
  stageCode: string;
  stageName: string;
  inspectionLotId: string | null;
  analysisDate: string;
  systemDate: string;
  postingDate: string;
  elements: AnalysisLine[];
}

export interface Certificate {
  id: string;
  contractId: string;
  inspectionLotId: string;
  inspectionLotNumber: string;
  lotId: string;
  lotNumber: string;
  analysisId: string | null;
  number: string;
  kind: CertificateKind;
  issuer: string;
  issuedDate: string;
  externalNumber: string | null;
  systemDate: string;
  postingDate: string;
}

/** The quality a lot is valued on, and where it comes from. */
export interface ActiveQuality {
  stage: { id: string; code: string; name: string } | null;
  /**
   * `analysis`: a stored analysis; `contractual`: the contract item's Contractual analysis (stage CA);
   * `typical`: the material's typical analysis (no TA analysis stored).
   */
  source: 'analysis' | 'contractual' | 'typical' | 'none';
  analysisId: string | null;
  lines: AnalysisLine[];
  /** With source `contractual`: each line's kind (payable / impurity / moisture) and where its value comes from. */
  contractual?: ContractualValue[];
}
