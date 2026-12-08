/** Valuation runs as the browser and the API see them. Pure and browser-safe. */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';

const isoDate = z.string().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');
const id = z.string().trim().min(1).max(100);

/**
 * What a run looks at. Empty: every hedging line of the organisation. KNOWN hedging lines keep their
 * frozen price unless `includeKnown` re-prices them from the price table as of the run date.
 */
export const runScopeSchema = z
  .object({
    /** The company whose valuation method the run uses (needed when the organisation has several). */
    companyId: id.optional(),
    /** Metal names, e.g. ["Nickel"]. */
    metals: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    contractId: id.optional(),
    /** Only hedging lines whose quote day lies in this period. */
    periodFrom: isoDate.optional(),
    periodTo: isoDate.optional(),
    includeKnown: z.boolean().optional(),
  })
  .refine((s) => !s.periodFrom || !s.periodTo || s.periodFrom <= s.periodTo, {
    message: 'The period must end on or after its start',
    path: ['periodTo'],
  });
export type RunScope = z.infer<typeof runScopeSchema>;

/** The body of POST /api/valuation-runs: any date, today, past or future. */
export const startRunInput = z.object({
  runDate: isoDate,
  scope: runScopeSchema.default({}),
});
export type StartRunInput = z.input<typeof startRunInput>;

export const RUN_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
};

/** A run saved as a simulation. */
export interface ValuationRun {
  id: string;
  number: string;
  runDate: string;
  status: RunStatus;
  scope: RunScope;
  companyId: string | null;
  valuationMethod: string;
  /** Hedging lines to classify, and how many are done. */
  progressTotal: number;
  progressDone: number;
  error: string | null;
  startedBy: string | null;
  startedByName: string | null;
  systemDate: string;
  postingDate: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Percent done (0-100): a finished run is 100 even without lines. */
export function progressPercent(
  run: Pick<ValuationRun, 'status' | 'progressDone' | 'progressTotal'>
): number {
  if (run.status === 'done') return 100;
  if (run.progressTotal <= 0) return 0;
  return Math.min(100, Math.floor((run.progressDone / run.progressTotal) * 100));
}

/** The scope in a few words, for the run list. */
export function describeScope(scope: RunScope): string {
  const parts: string[] = [];
  parts.push(scope.metals?.length ? scope.metals.join(', ') : 'All metals');
  if (scope.contractId) parts.push('one contract');
  if (scope.periodFrom || scope.periodTo) {
    parts.push(`quote days ${scope.periodFrom ?? '…'} to ${scope.periodTo ?? '…'}`);
  }
  if (scope.includeKnown) parts.push('KNOWN lines re-priced');
  return parts.join(' · ');
}

/** Where the user can see the hedging lines behind a figure (the contract page; the other screens link from there). */
export function contractUrl(side: 'buy' | 'sell', contractId: string): string {
  return `/process/${side === 'buy' ? 'purchasing' : 'sales'}/contracts/${encodeURIComponent(contractId)}`;
}

export function lotUrl(side: 'buy' | 'sell', lotId: string): string {
  return `/process/${side === 'buy' ? 'purchasing' : 'sales'}/lots?lot=${encodeURIComponent(lotId)}`;
}

export function pricingLineUrl(
  side: 'buy' | 'sell',
  contractId: string,
  pricingLineId: string
): string {
  return `${contractUrl(side, contractId)}?pricingLine=${encodeURIComponent(pricingLineId)}`;
}
