/**
 * Backtrading: a QP that starts before the day it is entered (its posting date) can no longer be
 * hedged at that price, so its lines are flagged and shown light red in every line table.
 * Pure and browser-safe.
 */
import { isBackdated } from '../posting/dates';
import { rowClassName } from '../ui/rows';

/** True when the QP starts before the posting date (the day the lines are entered). */
export function isBacktrading(qpStart: string, postingDate: string): boolean {
  return isBackdated(qpStart, postingDate);
}

/** Class names for a row of any line table (pricing lines, hedging lines, the hedging overview). */
export function lineRowClassName(line: { backtrading: boolean }): string {
  return rowClassName({ backtrading: line.backtrading });
}
