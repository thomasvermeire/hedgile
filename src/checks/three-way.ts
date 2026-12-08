/** The three-way match report as the browser needs it (data access: three-way.server.ts). */

export const matchGroups = [
  { id: 'quantity', label: 'Quantity' },
  { id: 'quality', label: 'Quality' },
  { id: 'payable', label: 'Payable %' },
  { id: 'prices', label: 'Prices' },
  { id: 'charges', label: 'Charges' },
  { id: 'amounts', label: 'Amounts (recalculated)' },
  { id: 'terms', label: 'Terms' },
] as const;
export type MatchGroupId = (typeof matchGroups)[number]['id'];

export type MatchStatus =
  /** Within the tolerance. */
  | 'ok'
  /** More than the tolerance away from the system's figure (or a text that differs). */
  | 'flagged'
  /** The system has no figure to compare with (e.g. no QP price published yet). */
  | 'not_comparable';

export interface MatchRow {
  key: string;
  group: MatchGroupId;
  label: string;
  /** The unit all figures of the row are shown in ("mt", "lb", "%", "USD", "USD/t", ...). */
  unit: string;
  /** What each of the three documents says (null: it does not say). */
  contract: string | null;
  delivery: string | null;
  analysis: string | null;
  /** The figure on the invoice. */
  invoice: string | null;
  /** The figure the system works out and the invoice is compared with. */
  expected: string | null;
  /** Where `expected` comes from, in words ("Lots of the delivery", "FA analysis", ...). */
  expectedSource: string;
  /** Signed deviation of the invoice from `expected`, in % (5 decimals); null when undefined. */
  deviationPct: string | null;
  status: MatchStatus;
}

export interface ThreeWayMatch {
  invoiceId: string;
  invoiceNumber: string;
  kind: 'provisional' | 'final';
  contractId: string;
  contractNumber: string;
  deliveryId: string | null;
  deliveryNumber: string | null;
  /** The tolerance in %, as it was when the match ran. */
  tolerancePct: number;
  /** The quality the invoice is checked against ("FA", "PA", "TA", "lots", "mixed"). */
  qualityStage: string;
  rows: MatchRow[];
  flagged: number;
  notComparable: number;
}
