/**
 * The contract's change history for its hedging lines (browser-safe). The rows are `audit_log` entries
 * `contract.hedging_rebuilt`, written when an event date (delivery, title transfer, a lot's delivery date)
 * moves a QP or confirms an estimate; `describeHedgingChange` words one of them.
 */
export const HEDGING_CHANGE_ACTION = 'contract.hedging_rebuilt';

export interface QpSummary {
  start: string | null;
  end: string | null;
  estimated: boolean;
}

export interface ContractChange {
  id: string;
  at: string;
  who: string | null;
  metal: string;
  kind: 'final' | 'provisional';
  oldQp: QpSummary;
  newQp: QpSummary;
  linesKept: number;
  linesRemoved: number;
  linesAdded: number;
  /** Kg per month (YYYY-MM) of the hedging lines before and after. */
  quantityBefore: Record<string, string>;
  quantityAfter: Record<string, string>;
  /** Shown on the daily hedging report as a negative and a positive line, or only logged here. */
  onHedgingReport: boolean;
  reportedBecause: string;
}

const month = (date: string | null): string => (date ? date.slice(0, 7) : 'no QP yet');

export function qpText(qp: QpSummary): string {
  const range = qp.start && qp.end ? `${month(qp.start)} (${qp.start} to ${qp.end})` : 'no QP yet';
  return qp.estimated ? `${range}, estimated` : range;
}

export function quantityText(byMonth: Record<string, string>): string {
  const entries = Object.entries(byMonth);
  return entries.length === 0 ? 'none' : entries.map(([m, kg]) => `${m}: ${kg} kg`).join(', ');
}

/** One change in words: what the QP was and is, which lines moved, the quantity per month. */
export function describeHedgingChange(c: ContractChange): string[] {
  const lines = [`QP ${qpText(c.oldQp)} → ${qpText(c.newQp)}`];
  if (c.kind === 'final') {
    lines.push(
      `Hedging lines: ${c.linesRemoved} moved out, ${c.linesAdded} moved in, ${c.linesKept} unchanged`,
      `Quantity per month before: ${quantityText(c.quantityBefore)}`,
      `Quantity per month after: ${quantityText(c.quantityAfter)}`,
      c.onHedgingReport
        ? `On the hedging report as a negative and a positive line (${c.reportedBecause})`
        : `Logged only, not on the hedging report (${c.reportedBecause})`
    );
  }
  return lines;
}
