// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createMemoryRouter,
  redirect,
  RouterProvider,
  type ActionFunctionArgs,
} from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Partner } from '../partners/partners';
import { ContractOverviewPage, NewContractPage } from './ContractOverviewPage';
import type { ContractPickers } from './ContractForm';
import type { ContractDetail } from './contracts';
import { contractBody } from './route';
import { overviewTabs } from './overview';

afterEach(cleanup);

const partner = (id: string, number: string, name: string): Partner =>
  ({ id, number, name, role: 'vendor' }) as unknown as Partner;

const pickers: ContractPickers = {
  partners: [partner('bp_glencore', 'V000001', 'Glencore International AG')],
  materials: [
    { id: 'mat_1', code: 'M-0001', name: 'Nickel intermediate', metal: 'Ni' },
    { id: 'mat_2', code: 'M-0002', name: 'Cobalt hydroxide', metal: 'Co' },
  ],
  references: [
    { id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash' },
    { id: 'ref_co', metal: 'Cobalt', name: 'MB Cobalt Standard' },
  ],
};

/** Renders the page with an action that records the JSON body the form would send. */
function renderNew(errors?: Record<string, string>, saveTo?: string) {
  const sent: unknown[] = [];
  const router = createMemoryRouter(
    [
      {
        path: '/process/purchasing/contracts/new',
        element: <NewContractPage direction="purchase" pickers={pickers} errors={errors} />,
        action: async ({ request }: ActionFunctionArgs) => {
          sent.push(contractBody(await request.formData(), 'purchase'));
          return saveTo ? redirect(saveTo) : null;
        },
      },
      { path: '/process/purchasing/contracts', element: <h1>The list</h1> },
    ],
    { initialEntries: ['/process/purchasing/contracts/new'] }
  );
  return { sent, router, ...render(<RouterProvider router={router} />) };
}

const saved: ContractDetail = {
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

function renderSaved(contract: ContractDetail = saved, errors?: Record<string, string>) {
  const sent: unknown[] = [];
  const overview = { contract } as unknown as Parameters<
    typeof ContractOverviewPage
  >[0]['overview'];
  const router = createMemoryRouter(
    [
      {
        path: '/process/purchasing/contracts/:contractId',
        element: (
          <ContractOverviewPage
            overview={{
              ...overview,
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
            }}
            pickers={pickers}
            contractValue={{ total: '3259110.37', currency: 'USD' }}
            errors={errors}
          />
        ),
        action: async ({ request }: ActionFunctionArgs) => {
          sent.push(contractBody(await request.formData(), 'purchase'));
          return null;
        },
      },
      { path: '/process/purchasing/contracts', element: <h1>The list</h1> },
    ],
    { initialEntries: ['/process/purchasing/contracts/con_1'] }
  );
  return { sent, router, ...render(<RouterProvider router={router} />) };
}

/** The read-only line of a card of the shared layout, found by its label. */
function lineOf(panel: HTMLElement, label: string): HTMLElement {
  const found = Array.from(panel.querySelectorAll<HTMLElement>('.rv-line__label')).find(
    (el) => el.textContent === label
  );
  if (!found?.parentElement) throw new Error(`No line ${label}`);
  return found.parentElement;
}

/** Saves the open line of that label (its own Save button). */
const saveLine = (label: string) =>
  userEvent.click(
    within(screen.getByRole('group', { name: `Editing ${label}` })).getByRole('button', {
      name: 'Save',
    })
  );

const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
const openTab = (name: string) => userEvent.click(tab(name));

describe('Contract record page', () => {
  it('AC2: a new contract opens a full-width page with Cancel and Create contract, not a side panel', () => {
    const { container } = renderNew();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New purchase contract');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Purchasing › Contracts › New purchase contract'
    );
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts'
    );
    expect(screen.getByRole('button', { name: 'Create contract' })).toHaveAttribute(
      'form',
      'contract-form'
    );
    expect(container.querySelector('.panel-form, .split')).toBeNull();
  });

  it('AC2: a saved contract has Save changes and its number as title', () => {
    renderSaved();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('PC000001');
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('AC3: a new contract has the tabs of a saved contract: Header, Item and quality, Pricing conditions', () => {
    renderNew();
    const names = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(names).toEqual(['Header', 'Item and quality', 'Pricing conditions']);
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    for (const card of ['Parties and references', 'Dates', 'Commercial terms']) {
      expect(within(header).getByRole('heading', { name: card })).toBeInTheDocument();
    }
    for (const label of ['Vendor', 'Start date', 'End date']) {
      expect(within(header).getByLabelText(label)).toBeInTheDocument();
    }
    for (const line of [
      'Our contract number',
      'Their contract number',
      'Delivery',
      'Shipment',
      'Posting date',
      'Holding title date',
      'Spot exchange rate',
      'Payment',
    ]) {
      expect(lineOf(header, line)).toBeInTheDocument();
    }
    expect(lineOf(header, 'Currency')).toHaveTextContent('USD');
    expect(lineOf(header, 'Provisional invoice')).toHaveTextContent('90');
    // their document reference is not part of the contract form, so a new contract has no line for it
    expect(within(header).queryByText('Their document reference')).toBeNull();
  });

  it('AC3 a new contract shows no Dates and provenance card and says 7 more after saving', () => {
    renderNew();
    expect(screen.queryByRole('region', { name: 'Dates and provenance' })).toBeNull();
    expect(screen.queryByText('Dates and provenance')).toBeNull();
    expect(screen.getByText('7 more after saving')).toBeInTheDocument();
  });

  it('AC3: on a new contract the activity sections are not shown, a note says how many open after saving', () => {
    renderNew();
    expect(screen.queryByRole('tablist', { name: 'Contract activity' })).toBeNull();
    for (const t of overviewTabs) {
      expect(screen.queryByRole('tab', { name: new RegExp(`^${t.label}`) })).toBeNull();
    }
    expect(screen.getByText(`${overviewTabs.length} more after saving`)).toBeInTheDocument();
  });

  it('AC3: on a saved contract the shared tabs come first, then Pricing lines and Hedging lines, then the pinned sections', () => {
    renderSaved();
    const names = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(names).toEqual([
      'Header',
      'Item and quality',
      'Pricing conditions',
      'Pricing lines',
      'Hedging lines',
      'Deliveries and lots',
      'Invoices',
    ]);
    for (const t of screen.getAllByRole('tab')) expect(t).toBeEnabled();
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.queryByText(/more after saving/)).toBeNull();
  });

  it('AC3: the Item and quality tab has the Item card and the quality table', async () => {
    renderSaved();
    await openTab('Item and quality');
    const panel = screen.getByRole('tabpanel', { name: 'Item and quality' });
    expect(lineOf(panel, 'Material')).toHaveTextContent('M-0001 · Nickel intermediate');
    expect(lineOf(panel, 'Quantity')).toHaveTextContent('5000 mt');
    expect(lineOf(panel, 'Tolerance')).toHaveTextContent('± 10%');
    expect(lineOf(panel, 'Quality spec')).toHaveTextContent('Not set');
    const table = within(panel).getAllByRole('table')[0]!;
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Element', 'Basis', 'Typical %', 'Min %', 'Max %', 'Value %', '']);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('NiNDW4038—');
  });

  it('AC2: the Contractual analysis is entered by hand: min and max per element, a moisture row included, sent with the contract', async () => {
    const { sent } = renderSaved();
    await openTab('Item and quality');
    const panel = screen.getByRole('tabpanel', { name: 'Item and quality' });
    expect(
      within(panel).getByRole('region', { name: 'Quality · contractual analysis' })
    ).toBeInTheDocument();
    // the saved item has no moisture line: the card offers one
    await userEvent.click(within(panel).getByRole('button', { name: '+ Add moisture (H2O)' }));
    const row = within(panel).getByLabelText('Typical %').closest('td') as HTMLElement;
    await userEvent.type(within(row).getByLabelText('Typical %'), '46');
    await userEvent.type(within(row).getByLabelText('Maximum %'), '50');
    await userEvent.click(within(row).getByRole('button', { name: 'Save' }));
    await userEvent.click(within(panel).getByRole('button', { name: 'Edit Ni' }));
    const ni = within(panel).getAllByLabelText('Maximum %')[0]!.closest('td') as HTMLElement;
    await userEvent.type(within(ni).getByLabelText('Maximum %'), '42');
    await userEvent.click(within(ni).getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const body = sent[0] as { items: { quality: Record<string, string>[] }[] };
    expect(body.items[0]?.quality).toEqual([
      {
        element: 'Ni',
        basis: 'NDW',
        percentage: '40',
        minPct: '38',
        maxPct: '42',
        contractualPct: '',
      },
      {
        element: 'H2O',
        basis: 'NWW',
        percentage: '46',
        minPct: '',
        maxPct: '50',
        contractualPct: '',
      },
    ]);
  });

  it('AC2: a moisture row left empty is not sent', async () => {
    const { sent } = renderSaved();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const body = sent[0] as { items: { quality: { element: string }[] }[] };
    expect(body.items[0]?.quality.map((q) => q.element)).toEqual(['Ni']);
  });

  it('AC3: the summary strip shows partner, period, material and quantity, currency and value', async () => {
    renderNew();
    const strip = screen.getByRole('region', { name: 'Summary' });
    expect(strip).toHaveTextContent('Not chosen yet');
    expect(strip).toHaveTextContent('Contract valueAfter save');
    await userEvent.selectOptions(screen.getByLabelText('Vendor'), 'bp_glencore');
    await saveLine('Vendor');
    await openTab('Item and quality');
    await userEvent.selectOptions(screen.getByLabelText('Material'), 'mat_1');
    await saveLine('Material');
    await userEvent.type(screen.getByLabelText('Quantity'), '5000');
    await saveLine('Quantity');
    expect(strip).toHaveTextContent('Glencore International AG');
    expect(strip).toHaveTextContent('Nickel intermediate · 5,000 mt');
    expect(strip).toHaveTextContent('USD · 90 %');
  });

  it('AC3: for a saved contract the strip shows its latest value', () => {
    renderSaved();
    const strip = screen.getByRole('region', { name: 'Summary' });
    expect(strip).toHaveTextContent('Contract value3,259,110.37 USD');
    expect(strip).toHaveTextContent('Period01 Jan 2019 – 31 Dec 2019');
  });

  it('AC4: pricing conditions are metal cards added with + Add metal; Cancel takes a new one away', async () => {
    const { sent } = renderNew();
    await openTab('Pricing conditions');
    expect(screen.getByText('No payable metals yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Add metal' }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add metal' }));
    expect(screen.getAllByRole('region', { name: 'Choose a reference' })).toHaveLength(2);
    const [first] = screen.getAllByRole('region', { name: 'Choose a reference' });
    // the new card's final line is open; Cancel on it takes the card away
    const cancels = within(first!).getAllByRole('button', { name: 'Cancel' });
    await userEvent.click(cancels[cancels.length - 1]!);
    expect(screen.getAllByRole('region', { name: 'Choose a reference' })).toHaveLength(1);
    const card = screen.getByRole('region', { name: 'Choose a reference' });
    await userEvent.selectOptions(within(card).getByLabelText('Metal reference'), 'ref_ni');
    await userEvent.click(within(card).getAllByRole('button', { name: 'Save' })[0]!);
    const named = screen.getByRole('region', { name: 'Nickel · LME Nickel Cash' });
    await userEvent.type(within(named).getByLabelText('Payable %'), '75');
    await userEvent.type(within(named).getByLabelText('Days (n)'), '10');
    await userEvent.click(within(named).getByRole('button', { name: 'Save' }));
    expect(within(named).getAllByRole('row')[1]).toHaveTextContent('Final75%');
    await userEvent.click(screen.getByRole('button', { name: 'Create contract' }));
    const body = sent[0] as { items: { pricing: unknown[] }[] };
    // one row sent: no fixed slots, no empty ones
    expect(body.items[0]?.pricing).toEqual([
      {
        metalReferenceId: 'ref_ni',
        kind: undefined,
        qpEvent: undefined,
        payablePct: '75',
        qpRule: 'first_n_business_days',
        qpN: 10,
        qpOffset: undefined,
        qpMonth: undefined,
      },
    ]);
  });

  it('AC4: a contract with no pricing rows sends none', async () => {
    const { sent } = renderNew();
    await userEvent.click(screen.getByRole('button', { name: 'Create contract' }));
    const body = sent[0] as {
      items: { pricing: unknown[] }[];
      charges: unknown[];
      containerLimits: unknown[];
    };
    expect(body.items[0]?.pricing).toEqual([]);
    expect(body.charges).toEqual([]);
    expect(body.containerLimits).toEqual([]);
  });

  it('AC4: each saved pricing row shows its rule in words, and its QP inputs are only those the rule uses', async () => {
    renderSaved();
    await openTab('Pricing conditions');
    const card = screen.getByRole('region', { name: 'Nickel · LME Nickel Cash' });
    const row = within(card).getAllByRole('row')[1]!;
    expect(row).toHaveTextContent(
      'Average of the first 10 business days of the month after the delivery month (M+1)'
    );
    await userEvent.click(within(row).getByRole('button', { name: /^Edit / }));
    const editing = within(card).getByLabelText('Quotational period').closest('td') as HTMLElement;
    expect(within(editing).getByLabelText('Days (n)')).toBeEnabled();
    expect(within(editing).queryByLabelText('Month (YYYY-MM)')).toBeNull();
    await userEvent.selectOptions(
      within(editing).getByLabelText('Quotational period'),
      'fixed_month'
    );
    expect(within(editing).queryByLabelText('Days (n)')).toBeNull();
    expect(within(editing).queryByLabelText('Months after (M+)')).toBeNull();
    await userEvent.type(within(editing).getByLabelText('Month (YYYY-MM)'), '2019-03');
    expect(editing).toHaveTextContent('Average of March 2019 (fixed month)');
    await userEvent.selectOptions(within(editing).getByLabelText('Quotational period'), 'spot');
    expect(editing).toHaveTextContent('Spot price');
  });

  it('AC5: a saved metal card is named after its metal and reference, a new one asks to choose one, never Metal 1', async () => {
    renderSaved();
    await openTab('Pricing conditions');
    expect(screen.getByRole('region', { name: 'Nickel · LME Nickel Cash' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Add metal' }));
    const fresh = screen.getByRole('region', { name: 'Choose a reference' });
    expect(within(fresh).getByLabelText('Metal reference')).toBeInTheDocument();
    expect(screen.queryByText(/Metal \d/)).toBeNull();
  });

  it('AC6: charges and container limits are added and removed, with no fixed empty slots', async () => {
    const { sent } = renderNew();
    await openTab('Pricing conditions');
    const charges = screen.getByRole('region', { name: 'Charges' });
    expect(within(charges).queryAllByLabelText('Charge')).toHaveLength(0);
    await userEvent.click(within(charges).getByRole('button', { name: '+ Add charge' }));
    await userEvent.click(within(charges).getByRole('button', { name: '+ Add charge' }));
    expect(within(charges).getAllByLabelText('Charge')).toHaveLength(2);
    await userEvent.type(within(charges).getAllByLabelText('Charge')[1]!, 'TC');
    await userEvent.type(within(charges).getAllByLabelText('Unit cost')[1]!, '35');
    // Cancel on a charge that was just added takes it away
    await userEvent.click(within(charges).getAllByRole('button', { name: 'Cancel' })[0]!);
    expect(within(charges).getAllByLabelText('Charge')).toHaveLength(1);
    await userEvent.click(within(charges).getByRole('button', { name: 'Save' }));
    await openTab('Item and quality');
    const item = screen.getByRole('tabpanel', { name: 'Item and quality' });
    await userEvent.click(within(item).getByRole('button', { name: '+ Add container type' }));
    await userEvent.type(within(item).getByLabelText('Container type'), 'Half height');
    await userEvent.type(within(item).getByLabelText('Max WMT'), '90');
    await userEvent.click(screen.getByRole('button', { name: 'Create contract' }));
    const body = sent[0] as { charges: unknown[]; containerLimits: unknown[] };
    expect(body.charges).toEqual([
      {
        code: 'TC',
        amountPerWmt: '35',
        unitBasis: 'wmt',
        direction: 'deduct',
        element: '',
        currency: 'USD',
      },
    ]);
    expect(body.containerLimits).toEqual([{ containerType: 'Half height', maxWmt: '90' }]);
  });

  it('AC2: each charge row has a Deduct / Add choice, Deduct first, and the choice is sent with the cost', async () => {
    const { sent } = renderNew();
    await openTab('Pricing conditions');
    const charges = screen.getByRole('region', { name: 'Charges' });
    await userEvent.click(within(charges).getByRole('button', { name: '+ Add charge' }));
    await userEvent.click(within(charges).getByRole('button', { name: '+ Add charge' }));
    const choices = within(charges).getAllByLabelText('Deduct or add');
    expect(choices).toHaveLength(2);
    for (const c of choices) expect(c).toHaveValue('deduct');
    expect(
      within(choices[0]!)
        .getAllByRole<HTMLOptionElement>('option')
        .filter((o) => o.value !== '')
        .map((o) => o.textContent)
    ).toEqual(['Deduct', 'Add']);
    await userEvent.type(within(charges).getAllByLabelText('Charge')[0]!, 'TC');
    await userEvent.type(within(charges).getAllByLabelText('Unit cost')[0]!, '35');
    await userEvent.type(within(charges).getAllByLabelText('Charge')[1]!, 'PREM');
    await userEvent.selectOptions(choices[1]!, 'add');
    await userEvent.type(within(charges).getAllByLabelText('Unit cost')[1]!, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Create contract' }));
    const body = sent[0] as {
      charges: { code: string; direction: string; amountPerWmt: string }[];
    };
    expect(body.charges.map((c) => [c.code, c.direction, c.amountPerWmt])).toEqual([
      ['TC', 'deduct', '35'],
      ['PREM', 'add', '10'],
    ]);
  });

  it('AC2: a saved contract opens with each charge on its own effect, and the choice is sent with the cost', async () => {
    const { sent } = renderSaved({
      ...saved,
      charges: [
        { ...saved.charges[0]!, code: 'TC' },
        { ...saved.charges[0]!, code: 'PREM', amountPerWmt: '10', direction: 'add' },
      ],
    });
    await openTab('Pricing conditions');
    const rows = within(screen.getByRole('region', { name: 'Charges' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('TC− Deduct35USDper WMT');
    expect(rows[2]).toHaveTextContent('PREM+ Add10USDper WMT');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const body = sent[0] as { charges: { code: string; direction: string }[] };
    expect(body.charges.map((c) => [c.code, c.direction])).toEqual([
      ['TC', 'deduct'],
      ['PREM', 'add'],
    ]);
  });

  it('AC6: a server error on a charge opens that charge row on the Pricing conditions tab', async () => {
    renderSaved(saved, { 'charges.0.amountPerWmt': 'Enter a number of 0 or more' });
    expect(tab('Pricing conditions')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Enter a number of 0 or more')).toBeInTheDocument();
  });

  it('AC7: a tab with a validation error shows a marker, and the first such tab opens', () => {
    renderSaved(saved, {
      'items.0.pricing.0.qpN': 'Enter the number of business days',
      'items.0.quantity': 'Enter a number above 0',
      endDate: 'The end date is before the start',
      'charges.0.code': 'Enter a code',
    });
    for (const name of ['Header', 'Item and quality', 'Pricing conditions']) {
      expect(within(tab(name)).getByRole('img', { name: 'has errors' })).toBeInTheDocument();
    }
    expect(
      within(tab('Deliveries and lots')).queryByRole('img', { name: 'has errors' })
    ).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved');
    expect(tab('Header')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('The end date is before the start')).toBeInTheDocument();
  });

  it('AC7: only the tabs with errors are marked', () => {
    renderSaved(saved, { 'items.0.pricing.0.metalReferenceId': 'Choose a metal reference' });
    expect(
      within(tab('Pricing conditions')).getByRole('img', { name: 'has errors' })
    ).toBeInTheDocument();
    expect(within(tab('Header')).queryByRole('img', { name: 'has errors' })).toBeNull();
    expect(within(tab('Item and quality')).queryByRole('img', { name: 'has errors' })).toBeNull();
    expect(tab('Pricing conditions')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Choose a metal reference')).toBeInTheDocument();
  });

  it('AC3: a contract with several items is not saved from this form (it would drop the others)', () => {
    const second = { ...saved.items[0]!, id: 'ci_2', lineNo: 2 };
    renderSaved({ ...saved, items: [saved.items[0]!, second] });
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getAllByText(/This contract has several items/).length).toBeGreaterThan(0);
  });
});

describe('Contract pages: unsaved changes', () => {
  const periodInput = () =>
    within(screen.getByRole('group', { name: 'Editing Period' })).getAllByRole('textbox')[0]!;
  const prompt = () => screen.findByRole('alertdialog', { name: 'Leave this page?' });

  it('leaving an untouched new contract does not ask, and the browser is not warned', async () => {
    const listen = vi.spyOn(window, 'addEventListener');
    renderNew();
    await userEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(listen.mock.calls.some(([type]) => String(type) === 'beforeunload')).toBe(false);
    listen.mockRestore();
  });

  it('a typed change on a new contract asks before leaving: Stay keeps it, Leave without saving goes', async () => {
    const { router } = renderNew();
    await userEvent.type(periodInput(), '01 Jan 2027');
    await userEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    const dialog = await prompt();
    expect(dialog).toHaveTextContent('You changed this contract and nothing is saved yet');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(router.state.location.pathname).toBe('/process/purchasing/contracts/new');
    expect(periodInput()).toHaveValue('01 Jan 2027');

    await userEvent.click(screen.getByRole('link', { name: 'Back to list' }));
    await userEvent.click(
      within(await prompt()).getByRole('button', { name: 'Leave without saving' })
    );
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();
  });

  it('the browser warns before closing a changed contract page', async () => {
    renderNew();
    await userEvent.type(periodInput(), '01 Jan 2027');
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('creating the contract is not stopped by the guard', async () => {
    const { sent } = renderNew(undefined, '/process/purchasing/contracts');
    await userEvent.type(periodInput(), '01 Jan 2027');
    await userEvent.click(screen.getByRole('button', { name: 'Create contract' }));
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('a saved contract asks before leaving once a line was changed and saved on the page', async () => {
    const { router } = renderSaved();
    await userEvent.click(screen.getByRole('link', { name: 'Back to list' }));
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();

    await router.navigate('/process/purchasing/contracts/con_1');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Period' }));
    await userEvent.clear(periodInput());
    await userEvent.type(periodInput(), '02 Jan 2019');
    await saveLine('Period');
    await userEvent.click(screen.getByRole('link', { name: 'Back to list' }));
    await userEvent.click(within(await prompt()).getByRole('button', { name: 'Stay' }));
    expect(router.state.location.pathname).toBe('/process/purchasing/contracts/con_1');
  });
});
