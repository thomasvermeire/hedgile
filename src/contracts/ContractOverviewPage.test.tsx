// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ContractOverviewPage } from './ContractOverviewPage';
import { overviewFigures, overviewTabs, type ContractOverview } from './overview';

afterEach(cleanup);

const totals = {
  deliveries: 1,
  lots: 1,
  nwwKg: '50000',
  ndwKg: '27000',
  elements: [{ element: 'Ni', kg: '10800' }],
};

const overview: ContractOverview = {
  contract: {
    id: 'con_1',
    direction: 'purchase',
    number: 'PC000001',
    partnerId: 'bp_1',
    partnerName: 'Glencore International AG',
    partnerNumber: 'V000001',
    startDate: '2019-01-01',
    endDate: '2019-12-31',
    currency: 'USD',
    status: 'open',
    systemDate: '2019-01-01T00:00:00Z',
    postingDate: '2019-01-01',
    externalNumber: null,
    counterpartyReference: null,
    provisionalPct: '90',
    spotExchangeRate: '1',
    deliveryDate: null,
    fixedCosts: '1500',
    freightReimbursement: null,
    charges: [{ code: 'TC', description: null, amountPerWmt: '35' }],
    containerLimits: [{ containerType: 'Half height', maxWmt: '90' }],
    items: [
      {
        id: 'ci_1',
        contractId: 'con_1',
        lineNo: 1,
        materialId: 'm',
        materialCode: 'M-0001',
        materialName: 'Intermediate',
        quantity: '5000',
        unit: 'mt',
        tolerancePct: '10',
        qualitySpec: null,
        quality: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
        pricing: [],
      },
    ],
  },
  totals,
  callOffs: [
    {
      id: 'co_1',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      direction: 'purchase',
      itemId: 'ci_1',
      number: 'PC000001/01',
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2019-02-01',
      systemDate: '2019-02-01',
      postingDate: '2019-02-01',
    },
  ],
  deliveries: [
    {
      id: 'dlv_1',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      direction: 'purchase',
      callOffId: 'co_1',
      callOffNumber: 'PC000001/01',
      number: 'PC000001/01/1',
      deliveryDate: '2019-03-01',
      containerType: null,
      systemDate: '2019-03-01',
      postingDate: '2019-03-01',
    },
  ],
  deliveryTotals: [{ deliveryId: 'dlv_1', totals }],
  lots: [
    {
      id: 'lot_1',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      direction: 'purchase',
      deliveryId: 'dlv_1',
      deliveryNumber: 'PC000001/01/1',
      number: 'PC000001/01/1/01',
      nwwKg: '50000',
      h2oPct: '46',
      ndwKg: '27000',
      storageLocationId: null,
      deliveryDate: '2019-03-05',
      systemDate: '2019-03-05',
      postingDate: '2019-03-05',
      elements: [{ element: 'Ni', percentage: '40', kg: '10800' }],
    },
  ],
  inspectionLots: [],
  analyses: [
    {
      id: 'ana_1',
      contractId: 'con_1',
      lotId: 'lot_1',
      lotNumber: 'PC000001/01/1/01',
      stageId: 'qs_fa',
      stageCode: 'FA',
      stageName: 'Final',
      inspectionLotId: null,
      analysisDate: '2019-03-10',
      systemDate: '2019-03-10',
      postingDate: '2019-03-10',
      elements: [{ element: 'Ni', percentage: '39', basis: 'NDW' }],
    },
  ],
  certificates: [],
  activeQuality: [],
  invoices: [
    {
      id: 'inv_1',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      direction: 'purchase',
      deliveryId: 'dlv_1',
      deliveryNumber: 'PC000001/01/1',
      number: 'PI000001',
      externalNumber: null,
      settlesInvoiceId: null,
      kind: 'provisional',
      invoiceDate: '2019-03-15',
      currency: 'USD',
      total: '100',
      amountDue: '90',
      systemDate: '2019-03-15',
      postingDate: '2019-03-15',
      nwwKg: '50000',
      ndwKg: '27000',
      fixedCosts: '0',
      freightReimbursement: '0',
      metalsTotal: '100',
      chargesTotal: '0',
      invoicedPct: '90',
      provisionalPaid: '0',
      lines: [
        {
          element: 'Ni',
          assayPct: '40',
          containedKg: '10800',
          payablePct: '75',
          payableKg: '8100',
          metalPrice: '12000',
          amount: '100',
        },
      ],
      charges: [],
    },
  ],
  pricingLines: [
    {
      id: 'pl_1',
      contractId: 'con_1',
      itemId: 'ci_1',
      metalReferenceId: 'ref',
      metal: 'Nickel',
      referenceName: 'LME Nickel Cash',
      payablePct: '75',
      qpRule: 'first_n_business_days',
      qpN: 10,
      qpOffset: 1,
      qpMonth: null,
      quantity: '5000',
      unit: 'mt',
      status: 'open',
      postingDate: '2019-01-01',
    },
  ],
  documents: [
    {
      id: 'att_1',
      objectType: 'delivery',
      objectId: 'dlv_1',
      filename: 'bl.pdf',
      contentType: 'application/pdf',
      size: 5,
    },
  ],
};

describe('ContractOverviewPage', () => {
  it('AC1 shows the eight tabs and switches between their panels', () => {
    render(<ContractOverviewPage overview={overview} />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(overviewTabs.map((t) => t.label));
    expect(screen.getByRole('tabpanel', { name: 'Details' })).toBeTruthy();
    expect(screen.queryByRole('tabpanel', { name: 'Invoices' })).toBeNull(); // hidden until selected
    fireEvent.click(screen.getByRole('tab', { name: 'Invoices' }));
    expect(screen.getByRole('tabpanel', { name: 'Invoices' }).textContent).toContain('PI000001');
    fireEvent.click(screen.getByRole('tab', { name: 'Hedging lines' }));
    expect(screen.getByRole('tabpanel', { name: 'Hedging lines' }).textContent).toContain('F6');
    fireEvent.click(screen.getByRole('tab', { name: 'Documents' }));
    expect(screen.getByTitle('bl.pdf').getAttribute('src')).toBe('/attachments/att_1');
  });

  it('AC2 every figure is a button that opens its provenance', () => {
    const { container } = render(<ContractOverviewPage overview={overview} />);
    const buttons = container.querySelectorAll('button.provenance__figure');
    expect(buttons.length).toBe(overviewFigures(overview).length);
    // each of them is a labelled popover trigger
    for (const b of buttons) expect(b.getAttribute('aria-haspopup')).toBe('dialog');
  });
});
