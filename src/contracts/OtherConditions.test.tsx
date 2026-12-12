// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type ActionFunctionArgs } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Partner } from '../partners/partners';
import { tabOfError } from '../laimon/ContractLayout';
import { ContractOverviewPage, NewContractPage } from './ContractOverviewPage';
import type { ContractPickers } from './ContractForm';
import type { ContractDetail } from './contracts';
import { errorTab, sentIndex } from './form-view';
import { overviewFigures, type ContractOverview } from './overview';
import { contractBody } from './route';

afterEach(cleanup);

const pickers: ContractPickers = {
  partners: [
    { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG', role: 'vendor' },
  ] as unknown as Partner[],
  materials: [{ id: 'mat_1', code: 'M-0001', name: 'Nickel intermediate', metal: 'Ni' }],
  references: [{ id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash' }],
};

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
  charges: [],
  otherConditions: [
    { lineNo: 1, description: 'Insurance', direction: 'deduct', amount: '2500', currency: 'USD' },
    {
      lineNo: 2,
      description: 'Inspection rebate',
      direction: 'add',
      amount: '300',
      currency: 'USD',
    },
  ],
  containerLimits: [],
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
      quality: [],
      pricing: [],
    },
  ],
};

function overviewOf(contract: ContractDetail): ContractOverview {
  return {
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
}

function renderPage(
  which: 'new' | 'saved',
  contract: ContractDetail = saved,
  errors?: Record<string, string>
) {
  const sent: Record<string, unknown>[] = [];
  const path =
    which === 'new'
      ? '/process/purchasing/contracts/new'
      : '/process/purchasing/contracts/:contractId';
  const router = createMemoryRouter(
    [
      {
        path,
        element:
          which === 'new' ? (
            <NewContractPage direction="purchase" pickers={pickers} errors={errors} />
          ) : (
            <ContractOverviewPage
              overview={overviewOf(contract)}
              pickers={pickers}
              contractValue={null}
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
    {
      initialEntries: [
        which === 'new'
          ? '/process/purchasing/contracts/new'
          : '/process/purchasing/contracts/con_1',
      ],
    }
  );
  return { sent, ...render(<RouterProvider router={router} />) };
}

const openPricing = () => userEvent.click(screen.getByRole('tab', { name: /^Pricing conditions/ }));
const costsCard = () =>
  screen.getByRole('region', { name: 'Fixed costs and other pricing conditions' });
const table = () => within(costsCard()).getByRole('group', { name: 'Other pricing conditions' });
const addButton = () =>
  within(costsCard()).getByRole('button', { name: '+ Add pricing condition' });
const submit = (which: 'new' | 'saved') =>
  userEvent.click(
    screen.getByRole('button', { name: which === 'new' ? 'Create contract' : 'Save changes' })
  );

describe('Fixed costs and other pricing conditions', () => {
  for (const which of ['new', 'saved'] as const) {
    it(`AC1 on a ${which} contract '+ Add pricing condition' opens one row with Effect, Amount, Currency (the contract's) and Description; Cancel removes it`, async () => {
      renderPage(which, { ...saved, otherConditions: [] });
      await openPricing();
      // the three fixed lines stay, the button is below them
      for (const line of ['Fixed costs', 'Freight reimbursement', 'Freight reimbursement cap']) {
        expect(within(costsCard()).getByText(line)).toBeInTheDocument();
      }
      expect(within(costsCard()).queryByLabelText('Effect')).toBeNull();
      await userEvent.click(addButton());
      const effect = within(costsCard()).getByLabelText('Effect');
      expect(effect).toHaveValue('deduct');
      expect(
        within(effect)
          .getAllByRole('option')
          .map((o) => o.textContent)
      ).toEqual(['− Deduct', '+ Add']);
      expect(within(costsCard()).getByLabelText('Amount')).toHaveValue('');
      expect(within(costsCard()).getByLabelText('Currency')).toHaveValue('USD');
      expect(within(costsCard()).getByLabelText('Description')).toHaveValue('');
      // one row per click
      expect(within(costsCard()).getAllByLabelText('Effect')).toHaveLength(1);
      await userEvent.click(within(costsCard()).getByRole('button', { name: 'Cancel' }));
      expect(within(costsCard()).queryByLabelText('Effect')).toBeNull();
      expect(within(costsCard()).queryAllByRole('row')).toHaveLength(0);
    });
  }

  it("AC1 the currency of a new row follows the contract's currency", async () => {
    renderPage('saved', { ...saved, currency: 'EUR', otherConditions: [] });
    await openPricing();
    await userEvent.click(addButton());
    expect(within(costsCard()).getByLabelText('Currency')).toHaveValue('EUR');
  });

  it('AC2 a row has no basis: no Basis column or input, unlike a charge', async () => {
    renderPage('saved');
    await openPricing();
    const headings = within(table())
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headings).toEqual(['Description', 'Effect', 'Amount', 'Currency', '']);
    await userEvent.click(addButton());
    expect(within(costsCard()).queryByLabelText(/basis/i)).toBeNull();
    expect(within(costsCard()).queryByLabelText('Unit basis')).toBeNull();
  });

  it('AC3 a new row is sent with the contract and the stored rows show with a pencil and ×', async () => {
    const { sent } = renderPage('new');
    await openPricing();
    await userEvent.click(addButton());
    await userEvent.type(within(costsCard()).getByLabelText('Description'), 'Insurance');
    await userEvent.type(within(costsCard()).getByLabelText('Amount'), '2500');
    await userEvent.click(within(costsCard()).getByRole('button', { name: 'Save' }));
    await userEvent.click(addButton());
    await userEvent.type(within(costsCard()).getByLabelText('Description'), 'Inspection rebate');
    await userEvent.selectOptions(within(costsCard()).getByLabelText('Effect'), 'add');
    await userEvent.type(within(costsCard()).getByLabelText('Amount'), '300');
    // a third row with nothing typed is not sent
    await submit('new');
    expect(sent[0]?.otherConditions).toEqual([
      { description: 'Insurance', direction: 'deduct', amount: '2500', currency: 'USD' },
      { description: 'Inspection rebate', direction: 'add', amount: '300', currency: 'USD' },
    ]);
  });

  it('AC3 a saved contract shows its rows as Description, Effect, Amount, Currency with Edit and Remove, and sends them back', async () => {
    const { sent } = renderPage('saved');
    await openPricing();
    const rows = within(table()).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Insurance− Deduct2500USD');
    expect(rows[2]).toHaveTextContent('Inspection rebate+ Add300USD');
    expect(within(rows[1]!).getByRole('button', { name: 'Edit Insurance' })).toBeInTheDocument();
    expect(
      within(rows[2]!).getByRole('button', { name: 'Remove Inspection rebate' })
    ).toBeInTheDocument();
    // edit one in place, remove the other
    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'Edit Insurance' }));
    const amountInput = within(costsCard()).getByLabelText('Amount');
    await userEvent.clear(amountInput);
    await userEvent.type(amountInput, '2750');
    await userEvent.click(within(costsCard()).getByRole('button', { name: 'Save' }));
    await userEvent.click(
      within(table()).getByRole('button', { name: 'Remove Inspection rebate' })
    );
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    await submit('saved');
    expect(sent[0]?.otherConditions).toEqual([
      { description: 'Insurance', direction: 'deduct', amount: '2750', currency: 'USD' },
    ]);
  });

  it('AC4 a server error opens the row it belongs to, on the Pricing conditions tab, counting only the sent rows', async () => {
    expect(tabOfError('otherConditions.1.amount')).toBe('pricing-conditions');
    expect(errorTab('otherConditions.0.currency')).toBe('pricing-conditions');
    renderPage('saved', saved, {
      'otherConditions.1.currency':
        'Other pricing conditions are in the contract currency (USD) until exchange rates exist',
      'otherConditions.0.description': 'Describe the condition',
    });
    expect(screen.getByRole('tab', { name: /^Pricing conditions/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const open = Array.from(costsCard().querySelectorAll('tr.rv-row--editing'));
    expect(open).toHaveLength(2);
    expect(open[0]).toHaveTextContent('Describe the condition');
    expect(open[0]).not.toHaveTextContent('contract currency');
    expect(open[1]).toHaveTextContent(
      'Other pricing conditions are in the contract currency (USD) until exchange rates exist'
    );
  });

  it('AC4 a blank row is not sent, so the server numbers the rows after it one lower (sentIndex)', async () => {
    const { sent } = renderPage('saved', { ...saved, otherConditions: [] });
    await openPricing();
    await userEvent.click(addButton());
    await userEvent.click(addButton());
    await userEvent.type(within(costsCard()).getAllByLabelText('Description')[1]!, 'Survey');
    await submit('saved');
    // only the second row is sent: it is otherConditions.0 for the server
    expect(sent[0]?.otherConditions).toEqual([
      { description: 'Survey', direction: 'deduct', amount: '', currency: 'USD' },
    ]);
    expect(sentIndex([true, false], 1)).toBe(0);
    expect(sentIndex([true, false], 0)).toBeNull();
  });

  it('AC5 each stored amount opens its "Why this value" and is one of the overview figures', async () => {
    const { container } = renderPage('saved');
    await openPricing();
    const figures = within(table()).getAllByRole('button', { name: /2500|300/ });
    expect(figures.map((b) => b.getAttribute('aria-haspopup'))).toEqual(['dialog', 'dialog']);
    expect(container.querySelectorAll('button.provenance__figure').length).toBe(
      overviewFigures(overviewOf(saved)).length
    );
    expect(overviewFigures(overviewOf(saved))).toEqual(
      expect.arrayContaining([
        { objectType: 'contract', objectId: 'con_1', field: 'other:1' },
        { objectType: 'contract', objectId: 'con_1', field: 'other:2' },
      ])
    );
  });

  it('AC7 a contract saved before this change shows no rows, only the button, and sends none', async () => {
    const { otherConditions: _none, ...older } = saved;
    const { sent } = renderPage('saved', older);
    await openPricing();
    expect(within(costsCard()).queryAllByRole('row')).toHaveLength(0);
    expect(addButton()).toBeInTheDocument();
    await submit('saved');
    expect(sent[0]?.otherConditions).toEqual([]);
    expect(overviewFigures(overviewOf(older)).some((f) => f.field.startsWith('other:'))).toBe(
      false
    );
  });
});
