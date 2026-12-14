/**
 * The rejection limit of an impurity penalty and the buyer's decision (story 6b1e8e1a; browser-safe, pure).
 *
 * Warning: a penalty row with a rejection limit warns when the content of the APPLIED stage (final once the
 * lot has an FA analysis, else provisional: PA, or a delivery's declared assays) is strictly above that limit,
 * in the row's unit on the dry basis (the same content the penalty is charged on). At the limit is within.
 *
 * Decision (lots only; a delivery without lots shows the warning but its decision waits for its lots): any
 * member records `reject` or `accept` (accept with extended penalty), with the decision date (posting date),
 * their name and an optional note. With accept the penalty simply continues at the same rate above the
 * rejection limit (the engine never stops at it) and documented extra costs (an amount in the contract
 * currency) are added to the lot's penalty. With reject the lot is marked rejected: it drops out of the
 * penalty totals, the contract's value snapshots and valuation runs (its lines and penalty).
 */
import { z } from 'zod';
import { penaltyUnitLabels, type PenaltyUnit } from './penalties';
import type { SourcePenalty } from './penalty-engine';

export const rejectionDecisions = ['reject', 'accept'] as const;
export type RejectionDecisionKind = (typeof rejectionDecisions)[number];

export const rejectionDecisionLabels: Record<RejectionDecisionKind, string> = {
  reject: 'Reject the lot',
  accept: 'Accept with extended penalty',
};

/** The decision stored for a lot (`lot_rejection_decisions`). */
export interface RejectionDecision {
  decision: RejectionDecisionKind;
  /** Documented extra costs added to the penalty (accept only); null when none. 2 decimals. */
  extraCosts: string | null;
  currency: string;
  note: string | null;
  /** The person who decided (user id) and their name as known now. */
  decidedBy: string;
  decidedByName: string | null;
  /** The decision date (posting date) and when it was recorded. */
  postingDate: string;
  systemDate: string;
}

/** One penalty row whose content is above its rejection limit. */
export interface RejectionLine {
  lineNo: number;
  elements: string;
  unit: PenaltyUnit;
  /** The content, in the row's unit (dry). */
  assay: string;
  rejectionLimit: string;
}

/** The warning of one lot or lot-less delivery: the applied stage's rows above their rejection limit. */
export interface RejectionWarning {
  stage: 'provisional' | 'final';
  /** The analysis the stage read (PA / FA, or the declared analysis' stage code); null when unknown. */
  stageCode: string | null;
  lines: RejectionLine[];
}

/** The penalty of one lot as its page shows it (`GET /api/lots/:id/penalty`). */
export interface LotPenalty {
  contractId: string;
  currency: string;
  source: SourcePenalty;
}

const decimal = /^\d+(\.\d{1,2})?$/;

/** The decision body (`POST /api/lots/:id/rejection-decision`). The posting date is checked by the server. */
export const rejectionDecisionInput = z
  .object({
    decision: z.enum(rejectionDecisions, {
      error: 'Choose reject or accept with extended penalty',
    }),
    extraCosts: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v.replace(/,/g, '') : null))
      .refine((v) => v === null || decimal.test(v), {
        message: 'Enter an amount of 0 or more, at most 2 decimals',
      }),
    note: z
      .string()
      .trim()
      .max(1000, 'Keep the note to 1,000 characters')
      .optional()
      .transform((v) => (v ? v : null)),
    postingDate: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.decision === 'reject' && v.extraCosts !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['extraCosts'],
        message: 'Extra costs belong to an accepted lot; a rejected lot carries no penalty',
      });
    }
  });
export type RejectionDecisionInput = z.infer<typeof rejectionDecisionInput>;

/** "Pb+Zn 1.8 % is above its rejection limit of 1.5 %". */
export function rejectionLineText(line: RejectionLine): string {
  const unit = penaltyUnitLabels[line.unit];
  return `${line.elements} ${line.assay} ${unit} is above its rejection limit of ${line.rejectionLimit} ${unit}`;
}

/** The warning in one sentence, naming the stage it was read from. */
export function rejectionWarningText(warning: RejectionWarning): string {
  const stage =
    warning.stage === 'final'
      ? `final analysis${warning.stageCode ? ` (${warning.stageCode})` : ''}`
      : `provisional analysis${warning.stageCode ? ` (${warning.stageCode})` : ''}`;
  return `${warning.lines.map(rejectionLineText).join('; ')}, by the ${stage}.`;
}

/** "Rejected by Ann Smith on 2026-12-14" style summary (the date is formatted by the caller). */
export function decisionTitle(decision: RejectionDecision): string {
  return decision.decision === 'reject' ? 'Rejected' : 'Accepted with extended penalty';
}
