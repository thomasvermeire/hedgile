/** Strategic inventory build-up: shared types, input schemas and the auditor notice. Browser-safe. */
import { z } from 'zod';

/** What the user must be told before a build-up is booked (and what the confirmation acknowledges). */
export const AUDITOR_NOTICE =
  'A strategic inventory build-up must be approved by the auditor. Booking it records your justification and moves the selected lots out of the hedged position; the auditor must approve it.';

const id = z.string().trim().min(1).max(100);

export const lotSelection = z.object({
  companyId: id,
  metal: z.string().trim().min(1).max(60),
  lotIds: z.array(id).min(1, 'Select at least one lot').max(500),
});
export type LotSelection = z.input<typeof lotSelection>;

export const eligibleQuery = z.object({ companyId: id, metal: z.string().trim().min(1).max(60) });

export const MEMO_SOURCES = ['none', 'laimon', 'rules', 'user'] as const;
export type MemoSource = (typeof MEMO_SOURCES)[number];

export const bookInput = lotSelection.extend({
  memo: z.string().trim().max(8000).default(''),
  memoSource: z.enum(MEMO_SOURCES).default('none'),
  /** The user has read that the auditor must approve; booking without it is refused. */
  auditorNoticeAcknowledged: z.literal(true, {
    error: 'Confirm that you know the auditor must approve this build-up',
  }),
});
export type BookInput = z.input<typeof bookInput>;

export const memoInput = z.object({
  memo: z.string().trim().min(1, 'Write the memo').max(8000),
});

/** A lot that can go strategic: purchased, final in quantity (final analysis) and in price (all lines KNOWN). */
export interface EligibleLot {
  lotId: string;
  lotNumber: string;
  contractId: string;
  contractNumber: string;
  deliveryDate: string;
  /** kg of the metal contained in the lot (net of reversals). */
  metalKg: string;
  /** USD per kg: weighted average price of the lot's active hedging lines. */
  unitPrice: string;
  /** USD: metalKg x unitPrice, rounded to 2 decimals. */
  valueUsd: string;
}

export interface BuildPreview {
  companyId: string;
  metal: string;
  lots: EligibleLot[];
  totalKg: string;
  totalValueUsd: string;
  /** USD per kg over the selection. */
  averagePrice: string;
  requiresAuditorApproval: true;
  auditorNotice: string;
}

export interface StrategicBuildLot {
  lotId: string;
  lotNumber: string;
  contractNumber: string;
  metalKg: string;
  unitPrice: string;
  valueUsd: string;
}

export interface StrategicBuild {
  id: string;
  number: string;
  companyId: string;
  companyName: string;
  metal: string;
  totalKg: string;
  totalValueUsd: string;
  memo: string;
  memoSource: MemoSource;
  auditorNoticeAcknowledged: boolean;
  systemDate: string;
  postingDate: string;
  lots: StrategicBuildLot[];
}

/** The pipeline of a metal for a company, from purchase to sale (kg of metal, from the hedging lines). */
export interface Pipeline {
  metal: string;
  companyName: string;
  purchases: { contracts: number; deliveredKg: string; notDeliveredKg: string; totalKg: string };
  sales: { contracts: number; deliveredKg: string; notDeliveredKg: string; totalKg: string };
  /** purchases delivered less sales delivered, before any strategic movement. */
  stockKg: string;
  /** kg already booked as strategic for this company and metal. */
  strategicKg: string;
}

export interface MemoDraft {
  memo: string;
  /** laimon: written by Laimon from the figures; rules: Hedgile's own template (Laimon off or unable). */
  source: 'laimon' | 'rules';
  pipeline: Pipeline;
}
