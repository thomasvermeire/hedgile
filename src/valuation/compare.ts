/**
 * Two valuation runs side by side: which hedging lines went from LAST KNOWN to KNOWN, and how the exposure
 * of each metal moved. Pure and browser-safe: it works on what the runs saved (their snapshot lines and the
 * Metal Reports built from them), never on the live hedging lines.
 */
import { amount, sub, toDecimalString } from '../units/decimal';
import type { RunLine } from './lines';
import type { MetalReport } from './report';
import type { ValuationRun } from './runs';

/** The Metal Report rows that show the exposure of a metal (the open positions and the net short / long). */
export const EXPOSURE_ROWS = [
  { key: 'openCurrentFixed', label: 'Open current & fixed' },
  { key: 'openPurchaseCommitments', label: 'Open purchase commitments' },
  { key: 'openSalesCommitments', label: 'Open sales commitments' },
  { key: 'shortNet', label: 'Short net' },
  { key: 'longNet', label: 'Long net' },
] as const;

/** A hedging line that was LAST KNOWN in the first run and is KNOWN in the second. */
export interface KnownLine {
  hedgingLineId: string;
  pricingLineId: string;
  contractId: string;
  contractNumber: string;
  lotNumber: string | null;
  side: 'buy' | 'sell';
  metal: string;
  quoteDay: string;
  quantityKg: string;
  /** USD per kg the first run valued the line at. */
  oldPrice: string;
  /** USD per kg the second run valued it at. */
  newPrice: string;
}

/** One exposure figure of a metal in both runs; every value is a decimal string (kg or USD). */
export interface ExposureChange {
  key: string;
  label: string;
  fromKg: string;
  toKg: string;
  differenceKg: string;
  fromValueUsd: string;
  toValueUsd: string;
  differenceValueUsd: string;
}

export interface MetalExposureDifference {
  metal: string;
  fromClosingRate: string | null;
  toClosingRate: string | null;
  rows: ExposureChange[];
}

export interface RunComparisonResult {
  becameKnown: KnownLine[];
  exposure: MetalExposureDifference[];
  /** Hedging lines only the second run has / only the first run has. */
  linesAdded: number;
  linesRemoved: number;
}

export interface RunComparison extends RunComparisonResult {
  from: ValuationRun;
  to: ValuationRun;
}

/** Lines of the first run that are KNOWN in the second while they were LAST KNOWN in the first. */
export function becameKnown(from: readonly RunLine[], to: readonly RunLine[]): KnownLine[] {
  const before = new Map(from.map((l) => [l.hedgingLineId, l]));
  const result: KnownLine[] = [];
  for (const line of to) {
    const old = before.get(line.hedgingLineId);
    if (!old || old.storedStatus !== 'LAST_KNOWN' || line.storedStatus !== 'KNOWN') continue;
    result.push({
      hedgingLineId: line.hedgingLineId,
      pricingLineId: line.pricingLineId,
      contractId: line.contractId,
      contractNumber: line.contractNumber,
      lotNumber: line.lotNumber,
      side: line.side,
      metal: line.metal,
      quoteDay: line.quoteDay,
      quantityKg: line.quantityKg,
      oldPrice: old.price,
      newPrice: line.price,
    });
  }
  return result.sort(
    (a, b) =>
      a.metal.localeCompare(b.metal) ||
      a.contractNumber.localeCompare(b.contractNumber) ||
      a.quoteDay.localeCompare(b.quoteDay)
  );
}

const figure = (report: MetalReport | undefined, key: string) => {
  const row = report?.rows.find((r) => r.key === key);
  return { kg: row?.kg ?? '0', value: row?.valueUsd ?? '0' };
};

/** Exposure per metal in both runs and the difference (second minus first), exact. */
export function exposureDifference(
  from: readonly MetalReport[],
  to: readonly MetalReport[]
): MetalExposureDifference[] {
  const fromBy = new Map(from.map((r) => [r.metal, r]));
  const toBy = new Map(to.map((r) => [r.metal, r]));
  const metals = [...new Set([...fromBy.keys(), ...toBy.keys()])].sort();
  const diff = (a: string, b: string, places: number) =>
    toDecimalString(sub(amount(b), amount(a)), places);
  return metals.map((metal) => {
    const a = fromBy.get(metal);
    const b = toBy.get(metal);
    return {
      metal,
      fromClosingRate: a?.closingRate ?? null,
      toClosingRate: b?.closingRate ?? null,
      rows: EXPOSURE_ROWS.map(({ key, label }) => {
        const x = figure(a, key);
        const y = figure(b, key);
        return {
          key,
          label,
          fromKg: x.kg,
          toKg: y.kg,
          differenceKg: diff(x.kg, y.kg, 5),
          fromValueUsd: x.value,
          toValueUsd: y.value,
          differenceValueUsd: diff(x.value, y.value, 2),
        };
      }),
    };
  });
}

/** Lines in one run and not the other (by hedging line). */
export function countAddedRemoved(
  from: readonly RunLine[],
  to: readonly RunLine[]
): { linesAdded: number; linesRemoved: number } {
  const a = new Set(from.map((l) => l.hedgingLineId));
  const b = new Set(to.map((l) => l.hedgingLineId));
  return {
    linesAdded: [...b].filter((id) => !a.has(id)).length,
    linesRemoved: [...a].filter((id) => !b.has(id)).length,
  };
}

export function compareRuns(input: {
  fromLines: readonly RunLine[];
  toLines: readonly RunLine[];
  fromReports: readonly MetalReport[];
  toReports: readonly MetalReport[];
}): RunComparisonResult {
  return {
    becameKnown: becameKnown(input.fromLines, input.toLines),
    exposure: exposureDifference(input.fromReports, input.toReports),
    ...countAddedRemoved(input.fromLines, input.toLines),
  };
}
