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
  otherConditions: [],
  penalties: [
    {
      lineNo: 1,
      itemLineNo: null,
      elements: 'As',
      unit: 'pct',
      freeLimit: '0.2',
      step: '0.1',
      ratePerStep: '3',
      currency: 'USD',
      rateBasis: 'dmt',
      rejectionLimit: '0.5',
      proRata: false,
      cap: null,
    },
    {
      lineNo: 2,
      itemLineNo: null,
      elements: 'Pb+Zn',
      unit: 'pct',
      freeLimit: '3',
      step: '1',
      ratePerStep: '1.5',
      currency: 'USD',
      rateBasis: 'wmt',
      rejectionLimit: null,
      proRata: true,
      cap: '12',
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
const card = () => screen.getByRole('region', { name: 'Impurity penalties' });
const addButton = () => within(card()).getByRole('button', { name: '+ Add penalty' });
const submit = (which: 'new' | 'saved') =>
  userEvent.click(
    screen.getByRole('button', { name: which === 'new' ? 'Create contract' : 'Save changes' })
  );

describe('Impurity penalties card', () => {
  it('AC1 a contract with no penalty clause shows an empty card with only the add button, and sends no rows', async () => {
    const { sent } = renderPage('saved', { ...saved, penalties: [] });
    await openPricing();
    expect(within(card()).getByText('No penalty clause.')).toBeInTheDocument();
    expect(within(card()).queryAllByRole('row')).toHaveLength(0);
    await submit('saved');
    expect(sent[0]?.penalties).toEqual([]);
  });

  it('AC1 a saved contract lists its rows in words and sends them back unchanged', async () => {
    const { sent } = renderPage('saved');
    await openPricing();
    const rows = within(card()).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('As0.2 %3 USD per 0.1 % above, per dmt0.5 %No—');
    expect(rows[2]).toHaveTextContent('Pb+Zn3 %1.5 USD per 1 % above, per wmt—Yes12 USD');
    await submit('saved');
    expect(sent[0]?.penalties).toEqual([
      {
        elements: 'As',
        unit: 'pct',
        freeLimit: '0.2',
        step: '0.1',
        ratePerStep: '3',
        currency: 'USD',
        rateBasis: 'dmt',
        rejectionLimit: '0.5',
        proRata: 'false',
        cap: '',
        itemLineNo: '',
      },
      {
        elements: 'Pb+Zn',
        unit: 'pct',
        freeLimit: '3',
        step: '1',
        ratePerStep: '1.5',
        currency: 'USD',
        rateBasis: 'wmt',
        rejectionLimit: '',
        proRata: 'true',
        cap: '12',
        itemLineNo: '',
      },
    ]);
  });

  for (const which of ['new', 'saved'] as const) {
    it(`AC1 on a ${which} contract a penalty row is added, edited in place and removed`, async () => {
      const { sent } = renderPage(which, { ...saved, penalties: [] });
      await openPricing();
      await userEvent.click(addButton());
      expect(within(card()).getByLabelText('Currency')).toHaveValue('USD');
      expect(within(card()).getByLabelText('Rate basis')).toHaveValue('dmt');
      expect(within(card()).getByLabelText('Unit')).toHaveValue('pct');
      await userEvent.type(within(card()).getByLabelText('Element'), 'Hg');
      await userEvent.selectOptions(within(card()).getByLabelText('Unit'), 'ppm');
      await userEvent.type(within(card()).getByLabelText('Free limit'), '10');
      await userEvent.type(within(card()).getByLabelText('Step'), '1');
      await userEvent.type(within(card()).getByLabelText('Rate per step'), '0.25');
      await userEvent.type(within(card()).getByLabelText('Rejection limit'), '30');
      await userEvent.click(within(card()).getByRole('button', { name: 'Save' }));
      expect(within(card()).getAllByRole('row')[1]).toHaveTextContent(
        'Hg10 ppm0.25 USD per 1 ppm above, per dmt30 ppmNo'
      );
      await userEvent.click(within(card()).getByRole('button', { name: 'Edit Hg' }));
      const rate = within(card()).getByLabelText('Rate per step');
      await userEvent.clear(rate);
      await userEvent.type(rate, '0.30');
      await userEvent.selectOptions(within(card()).getByLabelText('Pro rata'), 'true');
      await userEvent.click(within(card()).getByRole('button', { name: 'Save' }));
      await submit(which);
      expect(sent[0]?.penalties).toEqual([
        expect.objectContaining({
          elements: 'Hg',
          unit: 'ppm',
          freeLimit: '10',
          step: '1',
          ratePerStep: '0.30',
          rejectionLimit: '30',
          proRata: 'true',
          currency: 'USD',
          rateBasis: 'dmt',
        }),
      ]);
      await userEvent.click(within(card()).getByRole('button', { name: 'Remove Hg' }));
      expect(within(card()).queryAllByRole('row')).toHaveLength(0);
      await submit(which);
      expect(sent[1]?.penalties).toEqual([]);
    });
  }

  it('AC1 a blank row is not sent, and a Cancel on a fresh row takes it away', async () => {
    const { sent } = renderPage('saved', { ...saved, penalties: [] });
    await openPricing();
    await userEvent.click(addButton());
    await userEvent.click(within(card()).getByRole('button', { name: 'Cancel' }));
    expect(within(card()).queryAllByRole('row')).toHaveLength(0);
    await userEvent.click(addButton());
    await userEvent.click(addButton());
    await userEvent.type(within(card()).getAllByLabelText('Element')[1]!, 'Cd');
    await submit('saved');
    expect(sent[0]?.penalties).toEqual([expect.objectContaining({ elements: 'Cd' })]);
    expect(sentIndex([true, false], 1)).toBe(0);
  });

  it('AC1 a server error opens the penalty row it belongs to on the Pricing conditions tab', async () => {
    expect(tabOfError('penalties.1.freeLimit')).toBe('pricing-conditions');
    expect(errorTab('penalties.0.step')).toBe('pricing-conditions');
    renderPage('saved', saved, {
      'penalties.1.rejectionLimit': 'The rejection limit must be above the free limit',
    });
    expect(screen.getByRole('tab', { name: /^Pricing conditions/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const open = Array.from(card().querySelectorAll('tr.rv-row--editing'));
    expect(open).toHaveLength(1);
    expect(open[0]).toHaveTextContent('The rejection limit must be above the free limit');
  });

  it('AC1 each stored rate opens its "Why this value" and is one of the overview figures', async () => {
    const { container } = renderPage('saved');
    await openPricing();
    expect(container.querySelectorAll('button.provenance__figure').length).toBe(
      overviewFigures(overviewOf(saved)).length
    );
    expect(overviewFigures(overviewOf(saved))).toEqual(
      expect.arrayContaining([
        { objectType: 'contract', objectId: 'con_1', field: 'penalty:1' },
        { objectType: 'contract', objectId: 'con_1', field: 'penalty:2' },
      ])
    );
  });
});
