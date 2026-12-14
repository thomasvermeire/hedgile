/**
 * Purchasing > Invoices as the browser needs it: the list rows, the match status of an invoice and
 * the settlement of a final invoice (data: reconcile.server.ts). Pure and browser-safe; the
 * comparison itself is the three-way match (src/checks), nothing is compared a second way here.
 */
import { deviationText, exceeds, toleranceAmount } from '../checks/deviation.js';
import type { MatchStatus, ThreeWayMatch } from '../checks/three-way.js';
import type { TwoStepMatch } from '../checks/two-step.js';
import { add, amount, roundValue, sub, toDecimalString, type Amount } from '../units/decimal.js';
import type { InvoiceKind } from './invoices.js';
import type { InvoiceRecalculation } from './recalculate.js';
import type { TermsMatch } from '../checks/terms-match.js';

/** `matched`: nothing flagged and everything compared; `deviations`: at least one field flagged; `na`: nothing flagged but some figures cannot be compared. */
export type InvoiceMatchStatus = 'matched' | 'deviations' | 'na';

export const matchStatusLabels: Record<InvoiceMatchStatus, string> = {
  matched: 'Matched',
  deviations: 'Deviations',
  na: 'n/a',
};

/** The status and its text ("matched", "3 deviations", "n/a") from the three-way match's counts. */
export function matchStatusOf(match: Pick<ThreeWayMatch, 'flagged' | 'notComparable'> | null): {
  status: InvoiceMatchStatus;
  text: string;
} {
  if (!match) return { status: 'na', text: 'n/a' };
  if (match.flagged > 0) {
    return {
      status: 'deviations',
      text: `${match.flagged} ${match.flagged === 1 ? 'deviation' : 'deviations'}`,
    };
  }
  if (match.notComparable > 0) return { status: 'na', text: 'n/a' };
  return { status: 'matched', text: 'matched' };
}

export interface InvoiceListRow {
  id: string;
  number: string;
  externalNumber: string | null;
  kind: InvoiceKind;
  partnerId: string;
  vendor: string;
  contractId: string;
  contractNumber: string;
  deliveryId: string | null;
  deliveryNumber: string | null;
  invoiceDate: string;
  currency: string;
  total: string;
  matchStatus: InvoiceMatchStatus;
  matchText: string;
  flagged: number;
}

export interface SettledInvoice {
  id: string;
  number: string;
  externalNumber: string | null;
  invoiceDate: string;
  currency: string;
  total: string;
  /** What was due on it: the amount treated as already paid. */
  amountDue: string;
}

export interface Settlement {
  /** `tied`: the final invoice names the provisional invoice; `delivery`: it settles all of its delivery's. */
  basis: 'tied' | 'delivery' | 'none';
  settled: SettledInvoice[];
  /** Sum of the settled provisional invoices' amounts due (Hedgile keeps no separate payments). */
  amountPaid: string;
  /** What the final invoice deducted as paid (its own `provisional_paid`). */
  deductedOnInvoice: string;
  finalTotal: string;
  /** Final total less the amount already paid. */
  expectedBalance: string;
  /** The balance the vendor invoiced: the final invoice's amount due. */
  vendorBalance: string;
  deviationPct: string | null;
  status: MatchStatus;
  tolerancePct: number;
}

export interface InvoiceReconciliation {
  id: string;
  number: string;
  externalNumber: string | null;
  kind: InvoiceKind;
  invoiceDate: string;
  currency: string;
  total: string;
  amountDue: string;
  vendor: string;
  contractId: string;
  contractNumber: string;
  deliveryId: string | null;
  deliveryNumber: string | null;
  matchStatus: InvoiceMatchStatus;
  matchText: string;
  /** The existing three-way match, with the water % and lot content rows. */
  match: ThreeWayMatch;
  /** Final invoices only. */
  settlement: Settlement | null;
  /** The invoice recalculated from its own printed inputs (story 6b1d7e73); `applies` false when not printed. */
  recalculation: InvoiceRecalculation;
  /** The quantity chain contract -> call-off -> delivery -> invoice on the contract basis (improvement 6b1d7e9b). */
  twoStep?: TwoStepMatch | null;
  /** Terms and prices against the contract and its pricing lines (story 6b1d7e86); absent in older fixtures. */
  terms?: TermsMatch;
}

/**
 * The expected balance of a final invoice and its comparison with the vendor's balance, exact, with
 * the strict tolerance rule of the three-way match (exactly at the tolerance passes).
 */
export function settlementOf(
  final: { total: string; amountDue: string; provisionalPaid: string },
  settled: SettledInvoice[],
  basis: Settlement['basis'],
  tolerancePct: number
): Settlement {
  const paid: Amount = settled.reduce((sum, i) => add(sum, amount(i.amountDue)), amount('0'));
  const expected = roundValue(sub(amount(final.total), paid));
  const vendor = amount(final.amountDue);
  const text = (a: Amount) => toDecimalString(roundValue(a), 2);
  return {
    basis,
    settled,
    amountPaid: text(paid),
    deductedOnInvoice: text(amount(final.provisionalPaid)),
    finalTotal: text(amount(final.total)),
    expectedBalance: text(expected),
    vendorBalance: text(vendor),
    deviationPct: deviationText(expected, vendor),
    status: exceeds(expected, vendor, toleranceAmount(tolerancePct)) ? 'flagged' : 'ok',
    tolerancePct,
  };
}

export interface InvoiceListFilters {
  search: string;
  kind: '' | InvoiceKind;
  status: '' | InvoiceMatchStatus;
}
export const NO_INVOICE_FILTERS: InvoiceListFilters = { search: '', kind: '', status: '' };

export const invoiceFiltersActive = (f: InvoiceListFilters): boolean =>
  f.search.trim() !== '' || f.kind !== '' || f.status !== '';

/** Search over invoice, contract and delivery numbers and the vendor; type and match status narrow it. */
export function filterInvoices(rows: InvoiceListRow[], f: InvoiceListFilters): InvoiceListRow[] {
  const q = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.kind && r.kind !== f.kind) return false;
    if (f.status && r.matchStatus !== f.status) return false;
    if (!q) return true;
    return [r.number, r.externalNumber, r.contractNumber, r.deliveryNumber, r.vendor].some((v) =>
      v?.toLowerCase().includes(q)
    );
  });
}

/** The address of the invoice list or of one invoice. */
export function invoicesUrl(invoiceId?: string): string {
  return `/process/purchasing/invoices${invoiceId ? `/${encodeURIComponent(invoiceId)}` : ''}`;
}
