// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContractOverviewPage } from './ContractOverviewPage';
import { reviewTabs } from '../laimon/ContractLayout';
import { overviewFigures, overviewTabs, type ContractOverview } from './overview';
import { NO_DECLARED_FIGURES } from '../deliveries/declared';
import { NO_SHIPMENT_REFERENCES } from '../deliveries/references';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
    ourReference: null,
    freightReimbursementCap: null,
    expectedDeliveryMonth: null,
    expectedShipmentMonth: null,
    paymentDaysProvisional: null,
    paymentDaysFinal: null,
    holdingTitleDate: null,
    provisionalPct: '90',
    spotExchangeRate: '1',
    deliveryDate: null,
    fixedCosts: '1500',
    freightReimbursement: null,
    charges: [
      {
        code: 'TC',
        description: null,
        amountPerWmt: '35',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: null,
        currency: 'USD',
      },
      {
        code: 'PREM',
        description: 'Premium',
        amountPerWmt: '10',
        unitBasis: 'dmt',
        direction: 'add',
        element: null,
        currency: 'USD',
      },
    ],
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
        toleranceOption: null,
        quantityBasis: null,
        quantityBasisElement: null,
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
      quantityBasis: null,
      quantityBasisElement: null,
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
      declared: NO_DECLARED_FIGURES,
      references: NO_SHIPMENT_REFERENCES,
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
      rejection: null,
      nwwKg: '50000',
      h2oPct: '46',
      ndwKg: '27000',
      ndwOverridden: false,
      assayStatus: 'awaiting',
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
      kind: 'final',
      qpEstimated: false,
      status: 'open',
      postingDate: '2019-01-01',
    },
  ],
  metalPricingLines: [
    {
      id: 'pl_1',
      contractId: 'con_1',
      itemId: 'ci_1',
      side: 'buy',
      lineKind: 'physical',
      kind: 'final',
      qpEstimated: false,
      qpEvent: null,
      metal: 'Ni',
      referenceId: 'ref',
      market: 'LME',
      referenceName: 'LME Nickel Cash',
      qpType: 'avg',
      qpRule: 'month_average',
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      quantityKg: '10800.00000',
      payablePct: '75',
      currency: 'USD',
      price: '11.5',
      priceStatus: 'LAST_KNOWN',
      backtrading: true,
      systemDate: '2019-01-05T00:00:00Z',
      postingDate: '2019-01-05',
      hedgingLineCount: 2,
    },
  ],
  changes: [],
  hedgingLines: [
    {
      id: 'mhl_1',
      pricingLineId: 'pl_1',
      lotId: null,
      quoteDay: '2019-01-02',
      quantityKg: '5400.00000',
      price: '11.4',
      status: 'KNOWN',
      priceDate: '2019-01-02',
      isReversal: false,
      reversesLineId: null,
      reversed: false,
      backtrading: false,
      systemDate: '2019-01-05T00:00:00Z',
      postingDate: '2019-01-05',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      side: 'buy',
      itemId: 'ci_1',
      metal: 'Ni',
      lineKind: 'physical',
      market: 'LME',
      referenceName: 'LME Nickel Cash',
      qpType: 'avg',
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      currency: 'USD',
    },
    {
      id: 'mhl_2',
      pricingLineId: 'pl_1',
      lotId: null,
      quoteDay: '2019-01-03',
      quantityKg: '5400.00000',
      price: '11.6',
      status: 'LAST_KNOWN',
      priceDate: '2019-01-02',
      isReversal: false,
      reversesLineId: null,
      reversed: false,
      backtrading: true,
      systemDate: '2019-01-05T00:00:00Z',
      postingDate: '2019-01-05',
      contractId: 'con_1',
      contractNumber: 'PC000001',
      side: 'buy',
      itemId: 'ci_1',
      metal: 'Ni',
      lineKind: 'physical',
      market: 'LME',
      referenceName: 'LME Nickel Cash',
      qpType: 'avg',
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      currency: 'USD',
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

const pickers = { partners: [], materials: [], references: [] };

function renderPage(shown: ContractOverview = overview, entry = '/') {
  const router = createMemoryRouter(
    [{ path: '/', element: <ContractOverviewPage overview={shown} pickers={pickers} /> }],
    { initialEntries: [entry] }
  );
  return render(<RouterProvider router={router} />);
}

/** Opens a section that is not pinned: through the More menu (its button shows the open section). */
function openFromMore(label: string) {
  const more = screen
    .getAllByRole('button')
    .find((b) => b.getAttribute('aria-haspopup') === 'true');
  if (!more) throw new Error('No More menu');
  fireEvent.click(more);
  fireEvent.click(within(screen.getByRole('group', { name: 'More sections' })).getByText(label));
}

describe('ContractOverviewPage', () => {
  it('AC1 shows the shared tabs beside the overview tabs and switches between their panels', () => {
    renderPage();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    // the edit tabs, then the pinned sections; the others sit in the More menu
    expect(tabs).toEqual([
      ...reviewTabs.map((t) => t.label),
      'Pricing lines',
      'Hedging lines',
      'Deliveries and lots',
      'Invoices',
    ]);
    expect(overviewTabs).toHaveLength(7);
    expect(screen.getByRole('tabpanel', { name: 'Header' })).toBeTruthy();
    expect(screen.queryByRole('tabpanel', { name: 'Invoices' })).toBeNull(); // hidden until selected
    fireEvent.click(screen.getByRole('tab', { name: 'Invoices' }));
    expect(screen.getByRole('tabpanel', { name: 'Invoices' }).textContent).toContain('PI000001');
    fireEvent.click(screen.getByRole('tab', { name: 'Hedging lines' }));
    const hedging = screen.getByRole('tabpanel', { name: 'Hedging lines' });
    expect(hedging.textContent).toContain('2019-01-03');
    expect(hedging.textContent).toContain('KNOWN');
    expect(hedging.textContent).toContain('LAST KNOWN');
    const total = within(hedging).getByRole('row', { name: /^Total/ });
    expect(total.textContent).toContain('10,800.000');
    fireEvent.click(screen.getByRole('tab', { name: 'Pricing lines' }));
    const pricing = screen.getByRole('tabpanel', { name: 'Pricing lines' });
    expect(pricing.textContent).toContain('LME Nickel Cash');
    expect(pricing.textContent).toContain('2019-01-012019-01-31');
    openFromMore('Documents');
    expect(screen.getByTitle('bl.pdf').getAttribute('src')).toBe('/attachments/att_1');
  });

  it('AC3 a final pricing line links its hedging line count to the Hedging lines tab, and the hedging section links back', () => {
    const final = overview.metalPricingLines[0] as ContractOverview['metalPricingLines'][number];
    renderPage({
      ...overview,
      metalPricingLines: [
        final,
        { ...final, id: 'pl_p', kind: 'provisional', hedgingLineCount: 0, price: '11.2' },
      ],
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Pricing lines' }));
    const pricing = screen.getByRole('tabpanel', { name: 'Pricing lines' });
    const rows = within(pricing).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual(['Provisional', 'Final']);
    expect(rows[0]?.querySelectorAll('td')[7]?.textContent).toBe('None');
    const link = within(pricing).getByRole('link', { name: '2 lines' });
    expect(link.getAttribute('href')).toBe('?tab=hedging#hedging-lines-pl_1');
    fireEvent.click(link);
    const hedging = screen.getByRole('tabpanel', { name: 'Hedging lines' });
    expect(hedging.hidden).toBe(false);
    expect(document.getElementById('panel-pricing')?.hidden).toBe(true);
    expect(document.getElementById('hedging-lines-pl_1')).toBeTruthy();
    fireEvent.click(within(hedging).getByRole('link', { name: /^Final · AVG final/ }));
    expect(document.getElementById('panel-pricing')?.hidden).toBe(false);
    expect(document.getElementById('panel-hedging')?.hidden).toBe(true);
  });

  it('AC3 ?tab= opens that tab of the contract page; an unknown tab opens the Header', () => {
    renderPage(overview, '/?tab=hedging');
    expect(screen.getByRole('tabpanel', { name: 'Hedging lines' }).hidden).toBe(false);
    cleanup();
    renderPage(overview, '/?tab=nope');
    expect(screen.getByRole('tabpanel', { name: 'Header' }).hidden).toBe(false);
    expect(screen.queryByRole('tabpanel', { name: 'Hedging lines' })).toBeNull();
  });

  it('AC3: the hedging tab lists the contract changes with old and new QP and the quantity per month', () => {
    renderPage({
      ...overview,
      changes: [
        {
          id: 'aud_1',
          at: '2018-12-10T10:00:00Z',
          who: 'Ann',
          metal: 'Nickel',
          kind: 'final',
          oldQp: { start: '2019-01-01', end: '2019-01-31', estimated: true },
          newQp: { start: '2019-02-01', end: '2019-02-28', estimated: false },
          linesKept: 0,
          linesRemoved: 22,
          linesAdded: 20,
          quantityBefore: { '2019-01': '355000.00000' },
          quantityAfter: { '2019-02': '355000.00000' },
          onHedgingReport: false,
          reportedBecause: 'no published prices: logged only',
        },
      ],
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Hedging lines' }));
    const card = screen.getByTestId('hedging-changes');
    expect(card.textContent).toContain('Nickel final');
    expect(card.textContent).toContain('2019-01 (2019-01-01 to 2019-01-31), estimated');
    expect(card.textContent).toContain('2019-02 (2019-02-01 to 2019-02-28)');
    expect(card.textContent).toContain('2019-01: 355000.00000 kg');
    expect(card.textContent).toContain('2019-02: 355000.00000 kg');
    expect(card.textContent).toContain('Logged only, not on the hedging report');
  });

  it('AC3: with no change the card says so', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Hedging lines' }));
    expect(screen.getByTestId('hedging-changes').textContent).toContain('No QP or hedging line');
  });

  it('AC2 the Header tab ends with the Dates and provenance card: dates and every contract figure', () => {
    renderPage();
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    const card = within(header).getByRole('region', { name: 'Dates and provenance' });
    // the card is the last card of the Header tab
    const cards = header.querySelectorAll('section.rv-card');
    expect(cards[cards.length - 1]).toBe(card);
    expect(card.textContent).toContain('System date');
    expect(card.textContent).toContain('Posting date');
    const figures = [...card.querySelectorAll('button.provenance__figure')].map(
      (b) => b.textContent
    );
    expect(figures).toEqual(['90%', '1', '1500', '35', '10', '90', '5000 mt', '10%']);
    // charges keep their sign: minus when deducted, plus when added
    const items = within(card)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '');
    expect(items).toContain('TC −35 USD per WMT');
    expect(items).toContain('PREM +10 USD per DMT (Premium)');
    expect(items).toContain('Half height 90');
    const table = within(card).getByRole('table', { name: 'Items' });
    expect(table.textContent).toContain('M-0001 · Intermediate');
    // the parties, period and currency lines are not repeated (they are lines of the Header tab)
    expect(card.textContent).not.toContain('Glencore');
  });

  it('AC2 with no charges or container limits the card says so; freight shows when set', () => {
    renderPage({
      ...overview,
      contract: {
        ...overview.contract,
        charges: [],
        containerLimits: [],
        fixedCosts: null,
        freightReimbursement: '250',
      },
    });
    const card = screen.getByRole('region', { name: 'Dates and provenance' });
    expect(card.textContent).toContain('No charges');
    expect(card.textContent).toContain('No container limits');
    expect(card.textContent).not.toContain('Fixed costs');
    expect(card.textContent).toContain('Freight reimbursement');
    const figures = [...card.querySelectorAll('button.provenance__figure')].map(
      (b) => b.textContent
    );
    expect(figures).toEqual(['90%', '1', '250', '5000 mt', '10%']);
  });

  it('AC2 a contract with several items shows the card under the read-only note, with every item', () => {
    const item = overview.contract.items[0] as ContractOverview['contract']['items'][number];
    renderPage({
      ...overview,
      contract: {
        ...overview.contract,
        items: [item, { ...item, id: 'ci_2', lineNo: 2, quantity: '700', tolerancePct: '5' }],
      },
    });
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(header.textContent).toContain('This contract has several items');
    const table = within(screen.getByRole('region', { name: 'Dates and provenance' })).getByRole(
      'table',
      {
        name: 'Items',
      }
    );
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(table.textContent).toContain('700 mt');
    expect(table.textContent).toContain('5%');
  });

  it('AC4 every figure listed by overviewFigures opens Why this value somewhere on the page', () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(url);
        return new Promise(() => undefined);
      })
    );
    const item = overview.contract.items[0] as ContractOverview['contract']['items'][number];
    const shown: ContractOverview = {
      ...overview,
      contract: {
        ...overview.contract,
        freightReimbursement: '250',
        items: [item, { ...item, id: 'ci_2', lineNo: 2 }],
      },
    };
    const { container } = renderPage(shown);
    for (const button of container.querySelectorAll('button.provenance__figure')) {
      fireEvent.click(button);
    }
    const opened = new Set(
      asked.map((url) => {
        const q = new URL(url, 'http://x').searchParams;
        return `${q.get('objectType')}|${q.get('objectId')}|${q.get('field')}`;
      })
    );
    const wanted = overviewFigures(shown).map((f) => `${f.objectType}|${f.objectId}|${f.field}`);
    expect(wanted).toContain('contract|con_1|freightReimbursement');
    expect(wanted).toContain('contract_item|ci_2|tolerancePct');
    for (const figure of wanted) expect(opened.has(figure), figure).toBe(true);
    expect(opened.size).toBe(new Set(wanted).size);
  });

  it('AC5 ?tab=overview opens the Header tab', () => {
    renderPage(overview, '/?tab=overview');
    expect(screen.getByRole('tabpanel', { name: 'Header' }).hidden).toBe(false);
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
    expect(screen.queryByRole('tabpanel', { name: 'Overview' })).toBeNull();
  });

  it('AC1 the saved contract page has no Overview tab, in the bar or in the More menu', () => {
    renderPage();
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.click(more);
    const menu = screen.getByRole('group', { name: 'More sections' });
    expect(within(menu).getByText('Documents')).toBeInTheDocument();
    expect(within(menu).queryByText('Overview')).toBeNull();
  });

  it('AC2 every figure is a button that opens its provenance', () => {
    const { container } = renderPage();
    const buttons = container.querySelectorAll('button.provenance__figure');
    expect(buttons.length).toBe(overviewFigures(overview).length);
    // each of them is a labelled popover trigger
    for (const b of buttons) expect(b.getAttribute('aria-haspopup')).toBe('dialog');
  });
});
