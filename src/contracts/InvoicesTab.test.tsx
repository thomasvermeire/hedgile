// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Invoice } from '../invoices/invoices';
import { InvoicesTab } from './OverviewTabs';
import type { ContractOverview } from './overview';

afterEach(cleanup);

/** GLN-PI-2018-0412 as the confirm stores it (story 6b1d7e71): its own printed figures. */
const printedInvoice: Invoice = {
  id: 'inv_1',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  direction: 'purchase',
  deliveryId: 'dlv_1',
  deliveryNumber: 'PC000001/01/1',
  number: 'PI000001',
  externalNumber: 'GLN-PI-2018-0412',
  settlesInvoiceId: null,
  kind: 'provisional',
  invoiceDate: '2018-12-20',
  currency: 'USD',
  total: '2185755.86',
  amountDue: '1967180.27',
  systemDate: '2018-12-20T10:00:00Z',
  postingDate: '2018-12-20',
  nwwKg: '1826872',
  ndwKg: '949973.44',
  fixedCosts: '0',
  freightReimbursement: '0',
  metalsTotal: '2395846.14',
  chargesTotal: '210090.28',
  invoicedPct: '90',
  provisionalPaid: '0',
  lines: [],
  charges: [],
  dueDate: '2018-12-25',
  dueDateSource: 'printed',
  printed: {
    pricingMonth: '2018-12',
    seller: 'Glencore International AG',
    billTo: 'Hedgile Limited',
    attention: null,
    material: 'Intermediate Product of Nickel Metallurgy',
    countryOfOrigin: 'New Caledonia',
    incoterm: 'FOB Port of Prony Bay, New Caledonia',
    contractReference: 'P118317',
    contractReferenceLabel: 'SALES CONTRACT NO',
    paymentReference: 'GLN-PI-2018-0412 / P118317',
    totalWmt: '1826.87200',
    moisturePct: '48.00',
    dmt: '949.97344',
    weightLines: [
      { containerType: 'HH containers', unit: 'WMT', wetWeight: '0.00000' },
      { containerType: 'QNVU/RNOU containers', unit: 'WMT', wetWeight: '1826.87200' },
    ],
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
        payableAmount: '2062642.65',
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
  },
};

const overviewWith = (invoices: Invoice[]) => ({ invoices }) as unknown as ContractOverview;

describe("the contract's Invoices tab", () => {
  it('AC5 shows the stored lines of a provisional invoice confirmed from its draft, as printed', () => {
    render(<InvoicesTab o={overviewWith([printedInvoice])} checks={{ status: 'idle' }} />);
    const weights = within(screen.getByRole('table', { name: 'Weight lines' }));
    expect(weights.getAllByRole('row')).toHaveLength(3);
    expect(weights.getByText('QNVU/RNOU containers')).toBeTruthy();
    expect(weights.getAllByText('1826.87200')).toHaveLength(1);
    const metals = within(screen.getByRole('table', { name: 'Contained metals' }));
    expect(metals.getByText('367.63972')).toBeTruthy();
    expect(metals.getByText('52358.32336')).toBeTruthy();
    const prices = within(screen.getByRole('table', { name: 'Metal price lines' }));
    expect(prices.getByText('$/lb')).toBeTruthy();
    expect(prices.getByText('13.83458')).toBeTruthy();
    expect(prices.getByText('2062642.65')).toBeTruthy();
    const charges = within(screen.getByRole('table', { name: 'Charge lines' }));
    expect(charges.getAllByRole('row')).toHaveLength(4);
    expect(charges.getByText('-146149.76')).toBeTruthy();
    expect(charges.getByText('On the final invoice')).toBeTruthy();
    expect(screen.getByText('1826.87200 WMT')).toBeTruthy();
    expect(screen.getByText('48.00 %')).toBeTruthy();
    expect(screen.getByText('949.97344 DMT')).toBeTruthy();
    expect(screen.getByText('2185755.86')).toBeTruthy();
    expect(screen.getByText('1967180.27')).toBeTruthy();
    expect(screen.getByText('25 Dec 2018')).toBeTruthy();
    expect(screen.getByText('GLN-PI-2018-0412 / P118317')).toBeTruthy();
  });

  it('AC5 an invoice computed by F9 still shows its computed metal lines', () => {
    const computed: Invoice = {
      ...printedInvoice,
      printed: null,
      lines: [
        {
          element: 'Ni',
          assayPct: '40',
          containedKg: '1000',
          payablePct: '70',
          payableKg: '700',
          metalPrice: '8015',
          amount: '5610.5',
        },
      ],
    };
    render(<InvoicesTab o={overviewWith([computed])} checks={{ status: 'idle' }} />);
    expect(screen.getByText('Price per mt')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Weight lines' })).toBeNull();
  });
});
