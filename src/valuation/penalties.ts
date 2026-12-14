/**
 * Contract and lot values of a valuation run net of impurity penalties (story 6b1e8e41; browser-safe, pure).
 * Value = Σ quantity × price of the run's own lines (as the Metal Report values them, USD), less the penalty
 * the run applied (`valuation_run_penalties`: final once a final analysis was posted by the run date, else
 * provisional). Only contracts with a penalty schedule are listed; the Metal Report rows per metal are not
 * changed (a penalty is not metal exposure). A penalty in another currency than USD is not deducted.
 */
import { add, amount, sub, toDecimalString, type Amount } from '../units/decimal';
import { lineValue, type RunLine } from './lines';

export interface RunPenalty {
  contractId: string;
  contractNumber: string;
  sourceKind: 'lot' | 'delivery';
  sourceId: string;
  sourceNumber: string;
  stage: 'provisional' | 'final' | null;
  /** What the run deducted (the calculable rows of the applied stage), 2 decimals. */
  amount: string;
  complete: boolean;
  provisionalAmount: string | null;
  finalAmount: string | null;
  currency: string;
}

export interface SourceValue {
  kind: 'lot' | 'delivery';
  id: string;
  number: string;
  stage: RunPenalty['stage'];
  complete: boolean;
  provisionalAmount: string | null;
  finalAmount: string | null;
  /** USD; for a delivery without lots its lines are the contract's no-lot lines, so gross is null. */
  grossUsd: string | null;
  penaltyUsd: string;
  netUsd: string | null;
}

export interface ContractValue {
  contractId: string;
  contractNumber: string;
  side: RunLine['side'] | null;
  currency: string;
  grossUsd: string;
  penaltyUsd: string;
  netUsd: string;
  sources: SourceValue[];
}

const ZERO = amount('0');
const usd = (a: Amount): string => toDecimalString(a, 2);
const sum = (lines: readonly RunLine[]): Amount =>
  lines.reduce((s, l) => add(s, lineValue(l)), ZERO);

export function contractValues(
  lines: readonly RunLine[],
  penalties: readonly RunPenalty[]
): ContractValue[] {
  const ids = [...new Set(penalties.map((p) => p.contractId))];
  return ids.map((contractId) => {
    const own = penalties.filter((p) => p.contractId === contractId);
    const ofContract = lines.filter((l) => l.contractId === contractId);
    const deducted = (p: RunPenalty): Amount => (p.currency === 'USD' ? amount(p.amount) : ZERO);
    const gross = sum(ofContract);
    const penalty = own.reduce((s, p) => add(s, deducted(p)), ZERO);
    return {
      contractId,
      contractNumber: own[0]?.contractNumber ?? '',
      side: ofContract[0]?.side ?? null,
      currency: own[0]?.currency ?? 'USD',
      grossUsd: usd(gross),
      penaltyUsd: usd(penalty),
      netUsd: usd(sub(gross, penalty)),
      sources: own.map((p) => {
        const lotGross =
          p.sourceKind === 'lot' ? sum(ofContract.filter((l) => l.lotId === p.sourceId)) : null;
        return {
          kind: p.sourceKind,
          id: p.sourceId,
          number: p.sourceNumber,
          stage: p.stage,
          complete: p.complete,
          provisionalAmount: p.provisionalAmount,
          finalAmount: p.finalAmount,
          grossUsd: lotGross === null ? null : usd(lotGross),
          penaltyUsd: usd(deducted(p)),
          netUsd: lotGross === null ? null : usd(sub(lotGross, deducted(p))),
        };
      }),
    };
  });
}
