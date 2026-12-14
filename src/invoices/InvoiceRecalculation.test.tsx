// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InvoiceRecalculationSection } from './InvoiceRecalculation';
import type { PrintedInvoice } from './invoices';
import { recalculateInvoice } from './recalculate';

afterEach(cleanup);

const printed = (niAmount: string): PrintedInvoice => ({
  pricingMonth: '2018-12',
  seller: 'Glencore International AG',
  billTo: null,
  attention: null,
  material: null,
  countryOfOrigin: null,
  incoterm: null,
  contractReference: 'P118317',
  contractReferenceLabel: null,
  paymentReference: null,
  totalWmt: '1826.87200',
  moisturePct: '48.00',
  dmt: '949.97344',
  weightLines: [{ containerType: 'QNVU/RNOU containers', unit: 'WMT', wetWeight: '1826.87200' }],
  containedMetals: [
    { element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' },
    { element: 'Co', gradePct: '2.50', quantity: '52358.32336', unit: 'lb' },
  ],
  priceLines: [
    {
      metal: 'Ni',
      priceUnit: '$/MT',
      unitPrice: '8015.00000',
      payablePct: '70.00',
      payableAmount: niAmount,
    },
    {
      metal: 'Co',
      priceUnit: '$/lb',
      unitPrice: '13.83458',
      payablePct: '46.00',
      payableAmount: '333203.49',
    },
  ],
  charges: [
    {
      code: 'SH',
      name: 'Shipping & Handling',
      unitBasis: '$/WMT',
      rate: '80.00000',
      amount: '-146149.76',
      onFinal: false,
    },
    {
      code: 'TC',
      name: 'Treatment Charge',
      unitBasis: '$/WMT',
      rate: '35.00000',
      amount: '-63940.52',
      onFinal: false,
    },
    {
      code: 'DC',
      name: 'Delivery costs',
      unitBasis: null,
      rate: null,
      amount: null,
      onFinal: true,
    },
  ],
});

const recalc = (niAmount: string, total: string, due: string) =>
  recalculateInvoice({
    kind: 'provisional',
    currency: 'USD',
    printed: printed(niAmount),
    total,
    invoicedPct: '90',
    amountDue: due,
    tolerance: { amount: '0.01', quantityPct: '0.001' },
  });

describe('InvoiceRecalculationSection (story 6b1d7e73)', () => {
  it('AC2 shows printed and recalculated side by side per line with the difference, and the tolerance from Settings', () => {
    render(
      <InvoiceRecalculationSection recalc={recalc('2062642.65', '2185755.86', '1967180.27')} />
    );
    const table = screen.getByRole('table', { name: 'Printed and recalculated figures' });
    const sh = within(table).getByRole('row', { name: 'Shipping & Handling' });
    const cells = within(sh)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    expect(cells.slice(2)).toEqual(['(146,149.76)', '(146,149.76)', '0', 'Match']);
    expect(within(table).getByRole('row', { name: 'Delivery costs' })).toHaveTextContent(
      'Settled later'
    );
    expect(screen.getByText('Arithmetic matches')).toBeInTheDocument();
    expect(screen.getByText(/0\.01 USD for amounts, 0\.001% for quantities/)).toBeInTheDocument();
    expect(table.querySelectorAll('tr.check-flagged')).toHaveLength(0);
  });

  it('AC2 AC5 highlights the line beyond the tolerance and the totals that follow it, nothing else', () => {
    render(
      <InvoiceRecalculationSection recalc={recalc('2062742.65', '2185855.86', '1967270.27')} />
    );
    const table = screen.getByRole('table', { name: 'Printed and recalculated figures' });
    const flagged = [...table.querySelectorAll('tr.check-flagged')].map((r) =>
      r.getAttribute('data-key')
    );
    expect(flagged).toEqual(['payable:Ni', 'total', 'provisional']);
    const ni = within(table).getByRole('row', { name: 'Payable Ni' });
    expect(
      within(ni)
        .getAllByRole('cell')
        .map((c) => c.textContent)
        .slice(2)
    ).toEqual(['2,062,742.65', '2,062,642.65', '100', 'Difference']);
    expect(within(table).getByRole('row', { name: 'Total value' })).toHaveTextContent(
      'Follows a difference'
    );
    expect(screen.getByText('1 difference, 3 highlighted')).toBeInTheDocument();
  });

  it('AC1 an invoice that is not printed says so', () => {
    render(
      <InvoiceRecalculationSection
        recalc={recalculateInvoice({
          kind: 'final',
          currency: 'USD',
          printed: null,
          total: '1',
          invoicedPct: '100',
          amountDue: '1',
          tolerance: { amount: '0.01', quantityPct: '0.001' },
        })}
      />
    );
    expect(screen.getByText(/^Not a printed invoice/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
