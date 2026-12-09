import { describe, expect, it } from 'vitest';
import {
  filterInvoices,
  invoicesUrl,
  matchStatusOf,
  NO_INVOICE_FILTERS,
  settlementOf,
  type InvoiceListRow,
  type SettledInvoice,
} from './reconcile';

const provisional = (amountDue: string): SettledInvoice => ({
  id: 'inv_1',
  number: 'PI000001',
  externalNumber: null,
  invoiceDate: '2018-12-20',
  currency: 'USD',
  total: '1000',
  amountDue,
});

describe('match status', () => {
  it('AC2: matched, n deviations, or n/a', () => {
    expect(matchStatusOf({ flagged: 0, notComparable: 0 })).toEqual({
      status: 'matched',
      text: 'matched',
    });
    expect(matchStatusOf({ flagged: 1, notComparable: 0 }).text).toBe('1 deviation');
    expect(matchStatusOf({ flagged: 3, notComparable: 2 })).toEqual({
      status: 'deviations',
      text: '3 deviations',
    });
    expect(matchStatusOf({ flagged: 0, notComparable: 2 })).toEqual({ status: 'na', text: 'n/a' });
    expect(matchStatusOf(null).status).toBe('na');
  });
});

describe('filters', () => {
  const rows = [
    {
      id: '1',
      number: 'PI000001',
      kind: 'provisional',
      vendor: 'Glencore',
      matchStatus: 'matched',
    },
    { id: '2', number: 'FI000001', kind: 'final', vendor: 'Traxys', matchStatus: 'deviations' },
  ].map((r) => ({
    externalNumber: null,
    contractNumber: 'PC000001',
    deliveryNumber: null,
    ...r,
  })) as unknown as InvoiceListRow[];

  it('AC2: search, type and match status narrow the list', () => {
    const ids = (f: Partial<typeof NO_INVOICE_FILTERS>) =>
      filterInvoices(rows, { ...NO_INVOICE_FILTERS, ...f }).map((r) => r.id);
    expect(ids({})).toEqual(['1', '2']);
    expect(ids({ search: 'glen' })).toEqual(['1']);
    expect(ids({ kind: 'final' })).toEqual(['2']);
    expect(ids({ status: 'deviations' })).toEqual(['2']);
    expect(ids({ kind: 'final', status: 'matched' })).toEqual([]);
    expect(ids({ search: 'nobody' })).toEqual([]);
  });

  it('AC2: a row opens the invoice page', () => {
    expect(invoicesUrl('inv 1')).toBe('/process/purchasing/invoices/inv%201');
    expect(invoicesUrl()).toBe('/process/purchasing/invoices');
  });
});

describe('settlement', () => {
  const final = (total: string, amountDue: string) => ({ total, amountDue, provisionalPaid: '0' });

  it('AC5: expected balance = final value less the amount already paid, exact', () => {
    const s = settlementOf(final('1000.10', '400.05'), [provisional('600.05')], 'tied', 5);
    expect(s).toMatchObject({
      amountPaid: '600.05',
      finalTotal: '1000.10',
      expectedBalance: '400.05',
      vendorBalance: '400.05',
      deviationPct: '0.00000',
      status: 'ok',
    });
  });

  it('AC5: the strict tolerance rule: exactly at it passes, above it is flagged', () => {
    const at = settlementOf(final('200', '105'), [provisional('100')], 'tied', 5);
    expect(at).toMatchObject({ expectedBalance: '100.00', deviationPct: '5.00000', status: 'ok' });
    const above = settlementOf(final('200', '105.01'), [provisional('100')], 'tied', 5);
    expect(above.status).toBe('flagged');
    const below = settlementOf(final('200', '94.99'), [provisional('100')], 'tied', 5);
    expect(below.status).toBe('flagged');
  });

  it('AC5: an expected balance of zero against a vendor balance is flagged', () => {
    const s = settlementOf(final('100', '10'), [provisional('100')], 'tied', 5);
    expect(s.deviationPct).toBeNull();
    expect(s.status).toBe('flagged');
    expect(settlementOf(final('100', '0'), [provisional('100')], 'tied', 5).status).toBe('ok');
  });
});
