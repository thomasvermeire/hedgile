/** The shapes of a drill-down, shared by the API and the browser. */
import type { DrillLine, DrillSpec, ReportRow } from './report';
import type { ValuationRun } from './runs';

export interface DrillEntry extends DrillLine {
  contractUrl: string;
  lotUrl: string | null;
  pricingLineUrl: string;
}

export interface DrillGroup {
  contractId: string;
  contractNumber: string;
  side: 'buy' | 'sell';
  contractUrl: string;
  /** The hedging lines of this contract and metal (Process > Hedging). */
  hedgingUrl: string;
  /** What this contract's lines add up to (kg and USD, signed). */
  kg: string;
  valueUsd: string;
  entries: DrillEntry[];
}

export interface DrillDown {
  run: Pick<ValuationRun, 'id' | 'number' | 'runDate'>;
  metal: string;
  row: ReportRow;
  basis: DrillSpec['basis'];
  /** The rows a derived figure is worked out from, as the report shows them. */
  derivedFrom: ReportRow[];
  groups: DrillGroup[];
  /** What the listed lines add up to; equal to the figure unless the row is derived. */
  sum: { kg: string; valueUsd: string };
  addsUp: boolean;
}

/** The row as a person names it: with its section when the label alone is ambiguous (Delivered & Fixed). */
export const rowName = (row: { section: string; label: string }) =>
  row.section.toLowerCase() === row.label.toLowerCase()
    ? row.label
    : `${row.section}: ${row.label}`;
