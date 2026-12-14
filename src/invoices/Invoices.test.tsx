// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { MatchRow, ThreeWayMatch } from '../checks/three-way';
import { InvoiceDetail } from './InvoiceDetail';
import { InvoicesList } from './InvoicesList';
import type { InvoiceListRow, InvoiceReconciliation } from './reconcile';
import { recalculateInvoice } from './recalculate';

afterEach(cleanup);

const listRow = (over: Partial<InvoiceListRow>): InvoiceListRow => ({
  id: 'inv_1',
  number: 'PI000001',
  externalNumber: null,
  kind: 'provisional',
  partnerId: 'bp_1',
  vendor: 'Glencore International AG',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  deliveryId: 'del_1',
  deliveryNumber: 'PC000001/01/1',
  invoiceDate: '2018-12-20',
  currency: 'USD',
  total: '3084961.91',
  matchStatus: 'matched',
  matchText: 'matched',
  flagged: 0,
  ...over,
});

const rows: InvoiceListRow[] = [
  listRow({}),
  listRow({
    id: 'inv_2',
    number: 'FI000001',
    kind: 'final',
    vendor: 'Traxys',
    invoiceDate: '2019-07-08',
    matchStatus: 'deviations',
    matchText: '2 deviations',
    flagged: 2,
  }),
  listRow({ id: 'inv_3', number: 'PI000002', matchStatus: 'na', matchText: 'n/a' }),
];

function renderList() {
  const router = createMemoryRouter(
    [
      { path: '/process/purchasing/invoices', element: <InvoicesList invoices={rows} /> },
      { path: '/process/purchasing/invoices/:invoiceId', element: <h1>One invoice</h1> },
    ],
    { initialEntries: ['/process/purchasing/invoices'] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe('Purchasing > Invoices list', () => {
  it('AC2: the table has type, vendor, contract, delivery, date, total and match status', () => {
    renderList();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Purchasing › Invoices'
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual([
      'Invoice',
      'Type',
      'Vendor',
      'Contract',
      'Delivery',
      'Date',
      'Total',
      'Match',
    ]);
    const first = within(screen.getByRole('link', { name: 'PI000001' }).closest('tr')!);
    expect(first.getByText('Provisional invoice')).toBeInTheDocument();
    expect(first.getByText('Glencore International AG')).toBeInTheDocument();
    expect(first.getByText('PC000001')).toBeInTheDocument();
    expect(first.getByText('PC000001/01/1')).toBeInTheDocument();
    expect(first.getByText('20 Dec 2018')).toBeInTheDocument();
    expect(first.getByText(/3,084,961\.91 USD/)).toBeInTheDocument();
    expect(first.getByText('matched')).toBeInTheDocument();
    const second = within(screen.getByRole('link', { name: 'FI000001' }).closest('tr')!);
    expect(second.getByText('2 deviations')).toBeInTheDocument();
  });

  it('AC2: the filter bar has search, type and match status and narrows the rows', async () => {
    const user = userEvent.setup();
    renderList();
    const bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('searchbox', { name: 'Search invoices' })).toBeInTheDocument();
    await user.type(within(bar).getByRole('searchbox'), 'traxys');
    expect(screen.queryByRole('link', { name: 'PI000001' })).toBeNull();
    expect(screen.getByRole('link', { name: 'FI000001' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear filters/i }));
    await user.selectOptions(within(bar).getByRole('combobox', { name: 'Match' }), 'na');
    expect(
      screen.getAllByRole('link').filter((l) => /^(PI|FI)/.test(l.textContent ?? ''))
    ).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'PI000002' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear filters/i }));
    await user.selectOptions(within(bar).getByRole('combobox', { name: 'Type' }), 'final');
    expect(screen.getByText('Showing 1 of 3 invoices')).toBeInTheDocument();
    await user.type(within(bar).getByRole('searchbox'), 'zzz');
    expect(screen.getByText('No invoices match the filters.')).toBeInTheDocument();
  });

  it('an empty list points to Process > Documents, never the old Process Documents name', () => {
    const router = createMemoryRouter(
      [{ path: '/process/purchasing/invoices', element: <InvoicesList invoices={[]} /> }],
      { initialEntries: ['/process/purchasing/invoices'] }
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('link', { name: 'Process > Documents' })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
    expect(screen.queryByText(/Process Documents/)).not.toBeInTheDocument();
  });

  it('AC2: a row opens the invoice page', async () => {
    const user = userEvent.setup();
    const { router } = renderList();
    await user.click(screen.getByRole('link', { name: 'FI000001' }));
    expect(router.state.location.pathname).toBe('/process/purchasing/invoices/inv_2');
  });
});

const matchRow = (over: Partial<MatchRow> & Pick<MatchRow, 'key' | 'label'>): MatchRow => ({
  group: 'quantity',
  unit: 'mt',
  contract: null,
  delivery: null,
  analysis: null,
  invoice: '1',
  expected: '1',
  expectedSource: 'Lots of the delivery',
  deviationPct: '0.00000',
  status: 'ok',
  ...over,
});

const match: ThreeWayMatch = {
  invoiceId: 'inv_2',
  invoiceNumber: 'FI000001',
  kind: 'final',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  deliveryId: 'del_1',
  deliveryNumber: 'PC000001/01/1',
  tolerancePct: 5,
  qualityStage: 'FA',
  flagged: 2,
  notComparable: 0,
  rows: [
    matchRow({ key: 'nww', label: 'Wet weight (NWW)', invoice: '1826.872', expected: '1826.872' }),
    matchRow({
      key: 'ndw',
      label: 'Dry weight (DMT)',
      invoice: '1000',
      expected: '949.97344',
      deviationPct: '5.26610',
      status: 'flagged',
    }),
    matchRow({
      key: 'h2o',
      label: 'Water (H2O)',
      unit: '%',
      invoice: '45.26163',
      expected: '48',
      deviationPct: '-5.70494',
      status: 'flagged',
    }),
    matchRow({
      key: 'lotAssay:Ni',
      group: 'quality',
      label: 'Ni assay vs lot content',
      unit: '%',
      invoice: '38.7',
      expected: '38.7',
      expectedSource: 'Metal content of the lots (NDW-weighted)',
    }),
    matchRow({
      key: 'assay:Ni',
      group: 'quality',
      label: 'Ni assay',
      unit: '%',
      invoice: '38.7',
      expected: '39',
      expectedSource: 'FA analysis',
      deviationPct: '-0.76923',
    }),
  ],
};

const rec = (over: Partial<InvoiceReconciliation> = {}): InvoiceReconciliation => ({
  id: 'inv_2',
  number: 'FI000001',
  externalNumber: 'GLN-FI-2019-0187',
  kind: 'final',
  invoiceDate: '2019-07-08',
  currency: 'USD',
  total: '3000000',
  amountDue: '500000',
  vendor: 'Glencore International AG',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  deliveryId: 'del_1',
  deliveryNumber: 'PC000001/01/1',
  matchStatus: 'deviations',
  matchText: '2 deviations',
  match,
  settlement: {
    basis: 'tied',
    settled: [
      {
        id: 'inv_1',
        number: 'PI000001',
        externalNumber: 'GLN-PI-2018-0412',
        invoiceDate: '2018-12-20',
        currency: 'USD',
        total: '2777777.78',
        amountDue: '2500000',
      },
    ],
    amountPaid: '2500000.00',
    deductedOnInvoice: '2500000.00',
    finalTotal: '3000000.00',
    expectedBalance: '500000.00',
    vendorBalance: '520000.00',
    deviationPct: '4.00000',
    status: 'ok',
    tolerancePct: 5,
  },
  // computed by F9 from the lots: the recalculation from printed inputs does not apply
  recalculation: recalculateInvoice({
    kind: 'final',
    currency: 'USD',
    printed: null,
    total: '3000000',
    invoicedPct: '100',
    amountDue: '500000',
    tolerance: { amount: '0.01', quantityPct: '0.001' },
  }),
  ...over,
});

function renderDetail(r: InvoiceReconciliation) {
  const router = createMemoryRouter(
    [
      { path: '/process/purchasing/invoices/:invoiceId', element: <InvoiceDetail rec={r} /> },
      { path: '/process/purchasing/invoices', element: <h1>List</h1> },
    ],
    { initialEntries: ['/process/purchasing/invoices/inv_2'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('Purchasing > Invoices detail', () => {
  it('AC3: weights and water are shown against the lots, deviations above the tolerance highlighted', () => {
    renderDetail(rec());
    const section = within(screen.getByRole('region', { name: 'Weights and water' }));
    expect(section.getByText(/Water \(H2O\)/)).toBeInTheDocument();
    const water = section.getByText(/Water \(H2O\)/).closest('tr')!;
    expect(water).toHaveClass('check-flagged');
    expect(within(water).getByText('-5.7%')).toBeInTheDocument();
    expect(section.getByText(/Wet weight/).closest('tr')).not.toHaveClass('check-flagged');
  });

  it('AC4: both assay comparisons are shown: the lots and the analysis', () => {
    renderDetail(rec());
    const lots = within(
      screen.getByRole('region', { name: "Assays against the lots' metal content" })
    );
    expect(lots.getByText('Metal content of the lots (NDW-weighted)')).toBeInTheDocument();
    const analysis = within(screen.getByRole('region', { name: 'Assays against the FA analysis' }));
    expect(analysis.getByText('FA analysis')).toBeInTheDocument();
    expect(analysis.getByText('-0.769%')).toBeInTheDocument();
  });

  it('AC5: a final invoice shows the provisional invoice, the amount paid and the balances', () => {
    renderDetail(rec());
    const s = within(
      screen.getByRole('region', { name: 'Settlement of the provisional invoices' })
    );
    expect(s.getByRole('link', { name: 'GLN-PI-2018-0412' })).toHaveAttribute(
      'href',
      '/process/purchasing/invoices/inv_1'
    );
    expect(s.getByText(/names the provisional invoice it settles/)).toBeInTheDocument();
    expect(
      s.getByText('Expected balance (final value less already paid)').closest('tr')
    ).toHaveTextContent('500,000');
    expect(s.getByText(/Balance on the vendor/).closest('tr')).toHaveTextContent('520,000');
    expect(s.getByText('Within ±5%')).toBeInTheDocument();
  });

  it('AC5: a balance above the tolerance is flagged; an untied final invoice says so', () => {
    const base = rec();
    renderDetail(
      rec({
        settlement: {
          ...base.settlement!,
          basis: 'delivery',
          vendorBalance: '600000.00',
          deviationPct: '20.00000',
          status: 'flagged',
        },
      })
    );
    const s = within(
      screen.getByRole('region', { name: 'Settlement of the provisional invoices' })
    );
    expect(s.getByText('Above ±5%')).toBeInTheDocument();
    expect(s.getByText(/settles every provisional invoice of its delivery/)).toBeInTheDocument();
    expect(s.getByText(/Balance on the vendor/).closest('tr')).toHaveClass('check-flagged');
  });

  it('AC5: a provisional invoice has no settlement section', () => {
    renderDetail(rec({ kind: 'provisional', settlement: null }));
    expect(
      screen.queryByRole('region', { name: 'Settlement of the provisional invoices' })
    ).toBeNull();
    expect(screen.getByRole('region', { name: 'Three-way match of FI000001' })).toBeInTheDocument();
  });

  it('AC2: the page links to the contract and back to the list', () => {
    renderDetail(rec());
    expect(screen.getByRole('link', { name: 'PC000001' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts/con_1'
    );
    expect(screen.getByRole('link', { name: 'Invoices' })).toHaveAttribute(
      'href',
      '/process/purchasing/invoices'
    );
  });
});
