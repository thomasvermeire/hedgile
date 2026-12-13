// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type ActionFunctionArgs } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderReview, reviewPage, specimenFields } from '../laimon/review-test-support';
import type { Partner } from '../partners/partners';
import type { ContractPickers } from './ContractForm';
import { ContractOverviewPage } from './ContractOverviewPage';
import type { ContractDetail } from './contracts';
import { overviewTabs, type ContractOverview } from './overview';
import { contractBody } from './route';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pickers: ContractPickers = {
  partners: [
    { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG', role: 'vendor' },
  ] as unknown as Partner[],
  materials: [{ id: 'mat_1', code: 'M-0001', name: 'Nickel intermediate', metal: 'Ni' }],
  references: [{ id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash' }],
};

const contract: ContractDetail = {
  id: 'con_1',
  direction: 'purchase',
  number: 'PC000001',
  partnerId: 'bp_glencore',
  partnerName: 'Glencore International AG',
  partnerNumber: 'V000001',
  startDate: '2019-01-01',
  endDate: '2019-12-31',
  currency: 'USD',
  status: 'open',
  systemDate: '2019-01-01T00:00:00Z',
  postingDate: '2019-01-01',
  externalNumber: 'P118317',
  counterpartyReference: null,
  ourReference: '54917731',
  freightReimbursementCap: null,
  expectedDeliveryMonth: null,
  expectedShipmentMonth: null,
  paymentDaysProvisional: null,
  paymentDaysFinal: null,
  holdingTitleDate: null,
  provisionalPct: '90',
  spotExchangeRate: '1',
  deliveryDate: null,
  fixedCosts: null,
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
  ],
  containerLimits: [{ containerType: 'Half height', maxWmt: '90' }],
  items: [
    {
      id: 'ci_1',
      contractId: 'con_1',
      lineNo: 1,
      materialId: 'mat_1',
      materialCode: 'M-0001',
      materialName: 'Nickel intermediate',
      quantity: '5000',
      unit: 'mt',
      tolerancePct: '10',
      toleranceOption: null,
      quantityBasis: null,
      quantityBasisElement: null,
      qualitySpec: null,
      quality: [{ element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: null }],
      pricing: [
        {
          id: 'pc_1',
          itemId: 'ci_1',
          kind: 'final',
          metalReferenceId: 'ref_ni',
          metal: 'Nickel',
          referenceName: 'LME Nickel Cash',
          payablePct: '75',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 1,
          qpMonth: null,
          quantity: '5000',
          unit: 'mt',
        },
      ],
    },
  ],
};

const emptyOverview = {
  contract,
  totals: { deliveries: 0, lots: 0, nwwKg: '0', ndwKg: '0', elements: [] },
  callOffs: [],
  deliveries: [],
  deliveryTotals: [],
  lots: [],
  inspectionLots: [],
  analyses: [],
  certificates: [],
  activeQuality: [],
  invoices: [],
  pricingLines: [],
  metalPricingLines: [],
  hedgingLines: [],
  changes: [],
  documents: [],
} as unknown as ContractOverview;

function renderSaved() {
  const sent: ReturnType<typeof contractBody>[] = [];
  const router = createMemoryRouter(
    [
      {
        path: '/process/purchasing/contracts/:contractId',
        element: (
          <ContractOverviewPage
            overview={emptyOverview}
            pickers={pickers}
            contractValue={{ total: '3259110.37', currency: 'USD' }}
          />
        ),
        action: async ({ request }: ActionFunctionArgs) => {
          sent.push(contractBody(await request.formData(), 'purchase'));
          return null;
        },
      },
    ],
    { initialEntries: ['/process/purchasing/contracts/con_1'] }
  );
  return { sent, ...render(<RouterProvider router={router} />) };
}

async function renderDraft() {
  renderReview(reviewPage(specimenFields()));
  await screen.findByRole('heading', { name: /^New purchase contract/ });
}

const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent);

/** The cards of a tab (their titles) and the labels of its read-only lines, in page order. */
function layoutOf(tabId: string) {
  const panel = document.getElementById(`panel-${tabId}`) as HTMLElement;
  return {
    cards: Array.from(panel.querySelectorAll('.rv-card h3')).map((h) => h.textContent),
    lines: Array.from(panel.querySelectorAll('.rv-line__label')).map((l) => l.textContent),
  };
}

const isSubsequence = (small: (string | null)[], big: (string | null)[]) => {
  let at = 0;
  for (const item of big) if (item === small[at]) at++;
  return at === small.length;
};

describe('One layout for a draft and a saved contract', () => {
  it('AC1: a saved contract opens with the same header, summary card and tab set as a draft, the saved-only tabs after them', async () => {
    await renderDraft();
    const draft = {
      title: screen.getByRole('heading', { level: 1 }).tagName,
      summary: Array.from(
        screen
          .getByRole('region', { name: 'Summary' })
          .querySelectorAll('.record-page__summary-label')
      ).map((el) => el.textContent),
      tabs: tabNames(),
      breadcrumb: screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent,
    };
    expect(draft.tabs).toEqual(['Header', 'Item and quality', 'Pricing conditions']);
    cleanup();

    renderSaved();
    expect(screen.getByRole('heading', { level: 1 }).tagName).toBe(draft.title);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('PC000001');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toContain(
      'Process › Purchasing › Contracts'
    );
    expect(draft.breadcrumb).toContain('Process › Purchasing › Contracts');
    expect(
      Array.from(
        screen
          .getByRole('region', { name: 'Summary' })
          .querySelectorAll('.record-page__summary-label')
      ).map((el) => el.textContent)
    ).toEqual(draft.summary);
    // the shared tabs come first, in the draft's order; the saved-only tabs follow
    expect(tabNames().slice(0, 3)).toEqual(draft.tabs);
    expect(tabNames().slice(3)).toEqual([
      'Pricing lines',
      'Hedging lines',
      'Deliveries and lots',
      'Invoices',
    ]);
    expect(overviewTabs.map((t) => t.label)).toContain('Waterfall');
    // the same tab bar: contract terms as a segmented control
    expect(screen.getByRole('tablist', { name: 'Contract terms' })).toHaveClass('segmented');
  });

  it('AC2: each shared tab shows its fields in the same cards, order and labels as the draft', async () => {
    await renderDraft();
    const draft = {
      details: layoutOf('details'),
      item: layoutOf('item'),
      pricing: layoutOf('pricing-conditions'),
    };
    cleanup();
    renderSaved();
    const saved = {
      details: layoutOf('details'),
      item: layoutOf('item'),
      pricing: layoutOf('pricing-conditions'),
    };
    // Header: the same three cards, the saved page ending with its Dates and provenance card; every
    // draft line is there in the same order, the saved page adding the terms a draft does not carry
    // (holding title date, spot exchange rate)
    expect(saved.details.cards).toEqual([...draft.details.cards, 'Dates and provenance']);
    expect(draft.details.cards).toEqual(['Parties and references', 'Dates', 'Commercial terms']);
    expect(isSubsequence(draft.details.lines, saved.details.lines)).toBe(true);
    // Item and quality: item, contractual analysis and container limits, as in review mode
    expect(saved.item.cards).toEqual(draft.item.cards);
    expect(saved.item.cards).toEqual([
      'Item',
      'Quality · contractual analysis',
      'Delivery maximum per container type',
    ]);
    expect(isSubsequence(draft.item.lines, saved.item.lines)).toBe(true);
    // Pricing conditions: a card per metal, then charges, costs and the impurity penalties
    expect(saved.pricing.cards.slice(-3)).toEqual(draft.pricing.cards.slice(-3));
    expect(saved.pricing.cards).toEqual([
      'Nickel · LME Nickel Cash',
      'Charges',
      'Fixed costs and other pricing conditions',
      'Impurity penalties',
    ]);
    expect(saved.pricing.lines).toEqual([
      'Fixed costs',
      'Freight reimbursement',
      'Freight reimbursement cap',
    ]);
    expect(saved.pricing.lines).toEqual(draft.pricing.lines);
    // the section headings of the pricing tab
    const sections = Array.from(
      (document.getElementById('panel-pricing-conditions') as HTMLElement).querySelectorAll(
        '.rv-section__title'
      )
    ).map((h) => h.textContent);
    expect(sections).toEqual(['Metal pricing conditions', 'Non-metal pricing conditions']);
    // the container limit sits in the Item and quality tab, not in a tab of its own
    expect(screen.queryByRole('tab', { name: 'Charges and limits' })).toBeNull();
  });

  it('AC3 a draft in review shows no Dates and provenance card; a saved contract does', async () => {
    await renderDraft();
    expect(screen.queryByRole('region', { name: 'Dates and provenance' })).toBeNull();
    expect(screen.queryByText('Dates and provenance')).toBeNull();
    cleanup();
    renderSaved();
    expect(screen.getByRole('region', { name: 'Dates and provenance' })).toBeInTheDocument();
  });

  it('AC3: the differences are the status badge, the draft-only source pills, panel and actions, and the saved-only tabs', async () => {
    await renderDraft();
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('button', { name: /^Source of /, hidden: true }).length
    ).toBeGreaterThan(0);
    expect(screen.getByRole('complementary', { name: 'Source' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm and save contract' })).toBeInTheDocument();
    cleanup();

    const { container } = renderSaved();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /^Source of /, hidden: true })).toHaveLength(0);
    expect(screen.queryByRole('complementary', { name: 'Source' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm and save contract' })).toBeNull();
    expect(container.querySelector('.rv-banner, .teach-me')).toBeNull();
    // the saved-only tabs are made of the same cards, headings and tables as the shared ones
    for (const { id } of overviewTabs) {
      const panel = document.getElementById(`panel-${id}`) as HTMLElement;
      expect(panel.querySelector('section.rv-card'), id).not.toBeNull();
      expect(panel.querySelector('.rv-card__head h3'), id).not.toBeNull();
      expect(panel.querySelector('table.process-table'), id).toBeNull();
      // no heading of the old plain layout outside a card
      const bare = Array.from(panel.querySelectorAll('h3')).filter((h) => !h.closest('.rv-card'));
      expect(bare, id).toHaveLength(0);
    }
  });

  it('AC4: editing a saved contract opens a line with its pencil, and the body that is saved is the contract body', async () => {
    const { sent } = renderSaved();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const untouched = sent[0];
    expect(untouched).toMatchObject({
      partnerId: 'bp_glencore',
      ourReference: '54917731',
      currency: 'USD',
      provisionalPct: '90',
      spotExchangeRate: '1',
      charges: [
        {
          code: 'TC',
          amountPerWmt: '35',
          unitBasis: 'wmt',
          direction: 'deduct',
          element: '',
          currency: 'USD',
        },
      ],
      containerLimits: [{ containerType: 'Half height', maxWmt: '90' }],
    });

    // a read-only line, a pencil, then the real input, Save and Cancel of the line
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(within(header).queryByLabelText('Currency')).toBeNull();
    await userEvent.click(within(header).getByRole('button', { name: 'Edit Currency' }));
    const box = within(header).getByRole('group', { name: 'Editing Currency' });
    expect(within(box).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    await userEvent.selectOptions(within(box).getByLabelText('Currency'), 'EUR');
    await userEvent.click(within(box).getByRole('button', { name: 'Save' }));
    expect(within(header).getByText('EUR')).toBeInTheDocument();
    // the summary card follows the change
    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent('EUR · 90 %');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(sent[1]).toEqual({ ...untouched, currency: 'EUR' });
    // Cancel and Save changes are the page's, as before
    expect(screen.getByRole('link', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('AC4: Cancel on an open line leaves the saved value', async () => {
    renderSaved();
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    await userEvent.click(within(header).getByRole('button', { name: 'Edit Our contract number' }));
    const box = within(header).getByRole('group', { name: 'Editing Our contract number' });
    await userEvent.type(within(box).getByLabelText('Our contract number'), 'X');
    await userEvent.click(within(box).getByRole('button', { name: 'Cancel' }));
    expect(within(header).getByText('54917731')).toBeInTheDocument();
  });

  it('AC4: a contract with several items stays read-only', () => {
    const second = {
      ...(contract.items[0] as ContractDetail['items'][number]),
      id: 'ci_2',
      lineNo: 2,
    };
    const router = createMemoryRouter(
      [
        {
          path: '/c',
          element: (
            <ContractOverviewPage
              overview={
                {
                  ...emptyOverview,
                  contract: { ...contract, items: [contract.items[0], second] },
                } as ContractOverview
              }
              pickers={pickers}
            />
          ),
        },
      ],
      { initialEntries: ['/c'] }
    );
    render(<RouterProvider router={router} />);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getAllByText(/This contract has several items/).length).toBeGreaterThan(0);
  });

  it('AC5: the draft and the saved page are rendered by the one shared ContractLayout', () => {
    const draft = readFileSync('src/laimon/ContractReview.tsx', 'utf8');
    const saved = readFileSync('src/contracts/ContractOverviewPage.tsx', 'utf8');
    for (const source of [draft, saved]) {
      expect(source).toMatch(/<ContractLayout\b/);
      // neither builds the shared tabs itself
      expect(source).not.toMatch(/<(HeaderTab|ItemTab|MetalPricingSection|NonMetalSection)\b/);
    }
    const layout = readFileSync('src/laimon/ContractLayout.tsx', 'utf8');
    for (const tab of ['HeaderTab', 'ItemTab', 'MetalPricingSection', 'NonMetalSection']) {
      expect(layout).toContain(`<${tab}`);
    }
  });
});
