// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { calculateDeclared, NO_DECLARED_FIGURES } from '../deliveries/declared';
import { InvoiceDetail } from '../invoices/InvoiceDetail';
import { recalculateInvoice } from '../invoices/recalculate';
import type { InvoiceReconciliation } from '../invoices/reconcile';
import { TwoStepMatchSection } from './TwoStepMatch';
import { twoStepMatch, type TwoStepInput } from './two-step';

afterEach(cleanup);

const declared = {
  ...NO_DECLARED_FIGURES,
  ...calculateDeclared(
    {
      quantity: '1826.872',
      unit: 'mt',
      h2oPct: '48',
      assays: [{ element: 'Ni', percentage: '38.7' }],
    },
    { Ni: 'mt' }
  ),
  quantity: '1826.872',
  unit: 'mt' as const,
  h2oPct: '48',
  source: 'provisional_invoice' as const,
};

const input = (over: Partial<TwoStepInput> = {}): TwoStepInput => ({
  invoice: {
    id: 'inv_1',
    number: 'PI000001',
    externalNumber: 'GLN-PI-2018-0412',
    kind: 'provisional',
    invoiceDate: '2018-12-20',
    nwwKg: '1826872',
    ndwKg: '949973.44',
    printed: {
      moisturePct: '48.00',
      containedMetals: [{ element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' }],
    },
    lines: [],
  },
  contractNumber: 'PC000001',
  item: {
    quantity: '355',
    unit: 'mt',
    tolerancePct: '20',
    toleranceOption: 'seller',
    quantityBasis: 'contained_metal',
    quantityBasisElement: 'Ni',
    quality: [
      { element: 'H2O', percentage: '46', basis: 'NWW' },
      { element: 'Ni', percentage: '40', basis: 'NDW' },
    ],
  },
  callOff: {
    number: 'PC000001/01',
    quantity: '355',
    unit: 'mt',
    quantityBasis: 'contained_metal',
    quantityBasisElement: 'Ni',
  },
  delivery: { number: 'PC000001/01/1', declared },
  lots: [],
  finalAnalyses: [],
  otherInvoices: [],
  tolerancePct: 1,
  ...over,
});

describe('Two-step match section (improvement 6b1d7e9b)', () => {
  it('AC2 shows the chain contract, call-off, delivery, invoice on the contract basis', () => {
    render(<TwoStepMatchSection match={twoStepMatch(input())} />);
    const chain = screen.getByRole('table', { name: 'Quantity chain' });
    const headers = within(chain)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual([
      'Figure',
      'ContractPC000001355 mt contained Ni',
      'Call-offPC000001/01355 mt contained Ni',
      'Delivery (declared)PC000001/01/1',
      'Provisional invoiceGLN-PI-2018-0412',
    ]);
    const basisRow = within(chain)
      .getByText(/On the contract basis/)
      .closest('tr')!;
    expect(
      within(basisRow)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['355.00000', '355.00000', '367.63972', '367.63972']);
    // the contract's WMT is worked out from the typical analysis and marked
    const wmt = within(chain).getByText(/^WMT/).closest('tr')!;
    expect(within(wmt).getAllByRole('cell')[0]).toHaveTextContent('1,643.51852*');
    expect(within(wmt).getAllByRole('cell')[3]).toHaveTextContent('1,826.87200');
    expect(screen.getByTestId('two-step-source')).toHaveTextContent(
      'Matched against: Declared figures of delivery PC000001/01/1 (Provisional invoice)'
    );
  });

  it('AC3 highlights a step pair deviation above the tolerance', () => {
    render(<TwoStepMatchSection match={twoStepMatch(input())} />);
    const table = screen.getByRole('table', { name: 'Deviation per step' });
    const ni = within(table)
      .getByText(/^Contained Ni/)
      .closest('tr')!;
    const cells = within(ni).getAllByRole('cell');
    // contract -> call-off: 0; call-off -> delivery: +12.63972 mt, +3.6 % above ±1 %; delivery -> invoice: 0
    expect(cells.map((c) => c.textContent)).toEqual([
      '0.00000',
      '0%',
      '12.63972',
      '+3.6%',
      '0.00000',
      '0%',
    ]);
    expect(cells[3]).toHaveClass('check-flagged');
    expect(cells[1]).not.toHaveClass('check-flagged');
  });

  it('AC4 states the tolerance band on the invoice page', () => {
    render(<TwoStepMatchSection match={twoStepMatch(input())} />);
    expect(screen.getByTestId('two-step-band')).toHaveTextContent(
      "Contract tolerance band (±20% at the seller's option): 367.63972 mt Ni, within 284–426 mt (+3.56% vs 355) Within the band"
    );
  });

  it('AC5 shows double invoicing with the other invoice of the delivery', () => {
    const match = twoStepMatch(
      input({ otherInvoices: [{ ...input().invoice, id: 'inv_0', number: 'PI000000' }] })
    );
    render(<TwoStepMatchSection match={match} />);
    const section = within(screen.getByTestId('double-invoicing'));
    expect(section.getByText('Double invoicing')).toBeInTheDocument();
    expect(section.getByText('Yes: the same vendor invoice number').closest('tr')).toHaveClass(
      'check-flagged'
    );
  });

  it('AC6 says the delivery has no declared figures instead of showing zeros, next to the existing match on the invoice page', () => {
    const rec: InvoiceReconciliation = {
      id: 'inv_1',
      number: 'PI000001',
      externalNumber: 'GLN-PI-2018-0412',
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      currency: 'USD',
      total: '2185755.86',
      amountDue: '1967180.27',
      vendor: 'Glencore International AG',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      deliveryId: 'del_1',
      deliveryNumber: 'PC000001/01/1',
      matchStatus: 'na',
      matchText: 'n/a',
      match: {
        invoiceId: 'inv_1',
        invoiceNumber: 'PI000001',
        kind: 'provisional',
        contractId: 'con_1',
        contractNumber: 'PC000001',
        deliveryId: 'del_1',
        deliveryNumber: 'PC000001/01/1',
        tolerancePct: 1,
        qualityStage: 'lots',
        rows: [],
        flagged: 0,
        notComparable: 0,
      },
      settlement: null,
      recalculation: recalculateInvoice({
        kind: 'provisional',
        currency: 'USD',
        printed: null,
        total: '0',
        invoicedPct: '90',
        amountDue: '0',
        tolerance: { amount: '0.01', quantityPct: '0.001' },
      }),
      twoStep: twoStepMatch(
        input({ delivery: { number: 'PC000001/01/1', declared: NO_DECLARED_FIGURES } })
      ),
    };
    const router = createMemoryRouter(
      [{ path: '/process/purchasing/invoices/:invoiceId', element: <InvoiceDetail rec={rec} /> }],
      { initialEntries: ['/process/purchasing/invoices/inv_1'] }
    );
    render(<RouterProvider router={router} />);
    const section = within(screen.getByTestId('two-step-match'));
    expect(section.getByTestId('missing-delivery')).toHaveTextContent(
      'Delivery PC000001/01/1 has no declared figures.'
    );
    const chain = section.getByRole('table', { name: 'Quantity chain' });
    expect(within(chain).queryByText('0.00000')).toBeNull();
    // the existing three-way match is still on the page, after it
    expect(screen.getByRole('region', { name: 'Three-way match of PI000001' })).toBeInTheDocument();
  });
});
