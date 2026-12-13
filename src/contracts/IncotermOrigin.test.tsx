// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type ActionFunctionArgs } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Partner } from '../partners/partners';
import { ContractOverviewPage, NewContractPage } from './ContractOverviewPage';
import type { ContractPickers } from './ContractForm';
import type { ContractDetail } from './contracts';
import { errorTab } from './form-view';
import { tabOfError } from '../laimon/ContractLayout';
import { contractBody } from './route';

afterEach(cleanup);

const pickers: ContractPickers = {
  partners: [
    { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG', role: 'vendor' },
  ] as unknown as Partner[],
  materials: [{ id: 'mat_1', code: 'M-0001', name: 'Nickel intermediate', metal: 'Ni' }],
  references: [{ id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash' }],
};

/** Glencore P118317 / 54917731 with every term of the contract model set. */
const glencore: ContractDetail = {
  id: 'con_1',
  direction: 'purchase',
  number: 'PC000001',
  partnerId: 'bp_glencore',
  partnerName: 'Glencore International AG',
  partnerNumber: 'V000001',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  status: 'open',
  systemDate: '2018-11-18T00:00:00Z',
  postingDate: '2018-11-18',
  externalNumber: 'P118317',
  counterpartyReference: null,
  ourReference: '54917731',
  provisionalPct: '90',
  spotExchangeRate: '1',
  deliveryDate: '2018-12-15',
  fixedCosts: null,
  freightReimbursement: null,
  freightReimbursementCap: '12000',
  expectedDeliveryMonth: '2018-12',
  expectedShipmentMonth: '2019-01',
  paymentDaysProvisional: 5,
  paymentDaysFinal: 30,
  holdingTitleDate: '2018-12-20',
  incoterm: 'FOB',
  incotermPlace: 'Port of Prony Bay, New Caledonia',
  incotermVersion: '2020',
  charges: [],
  containerLimits: [],
  items: [
    {
      id: 'ci_1',
      contractId: 'con_1',
      lineNo: 1,
      materialId: 'mat_1',
      materialCode: 'M-0001',
      materialName: 'Nickel intermediate',
      quantity: '355',
      unit: 'mt',
      tolerancePct: '20',
      toleranceOption: 'seller',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      originCountry: 'NC',
      originText: 'New Caledonia',
      qualitySpec: null,
      quality: [],
      pricing: [
        {
          id: 'pc_1',
          itemId: 'ci_1',
          kind: 'final',
          metalReferenceId: 'ref_ni',
          metal: 'Nickel',
          referenceName: 'LME Nickel Cash',
          payablePct: '70',
          qpRule: 'month_average',
          qpN: null,
          qpOffset: 1,
          qpMonth: null,
          qpEvent: 'holding_title_certificate',
          quantity: '355',
          unit: 'mt',
        },
        {
          id: 'pc_2',
          itemId: 'ci_1',
          kind: 'provisional',
          metalReferenceId: 'ref_ni',
          metal: 'Nickel',
          referenceName: 'LME Nickel Cash',
          payablePct: '70',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 0,
          qpMonth: null,
          qpEvent: null,
          quantity: '355',
          unit: 'mt',
        },
      ],
    },
  ],
};

function renderPage(contract: ContractDetail | null) {
  const sent: ReturnType<typeof contractBody>[] = [];
  const action = async ({ request }: ActionFunctionArgs) => {
    sent.push(contractBody(await request.formData(), 'purchase'));
    return null;
  };
  const element = contract ? (
    <ContractOverviewPage
      overview={
        {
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
        } as unknown as Parameters<typeof ContractOverviewPage>[0]['overview']
      }
      pickers={pickers}
      contractValue={null}
    />
  ) : (
    <NewContractPage direction="purchase" pickers={pickers} />
  );
  const path = contract
    ? '/process/purchasing/contracts/:contractId'
    : '/process/purchasing/contracts/new';
  const router = createMemoryRouter([{ path, element, action }], {
    initialEntries: [contract ? '/process/purchasing/contracts/con_1' : path],
  });
  return { sent, ...render(<RouterProvider router={router} />) };
}

/** The read-only line of a card of the shared layout, found by its label. */
function lineOf(panel: HTMLElement, label: string): HTMLElement {
  const found = Array.from(panel.querySelectorAll<HTMLElement>('.rv-line__label')).find(
    (el) => el.textContent === label
  );
  if (!found?.parentElement) throw new Error(`No line ${label}`);
  return found.parentElement;
}

/** Opens a line with its pencil, lets the test type, and saves the line. */
async function editLine(label: string, edit: (box: HTMLElement) => Promise<void>) {
  await userEvent.click(screen.getByRole('button', { name: `Edit ${label}` }));
  const box = screen.getByRole('group', { name: `Editing ${label}` });
  await edit(box);
  await userEvent.click(within(box).getByRole('button', { name: 'Save' }));
}

describe('Incoterm and country of origin on the contract record page', () => {
  it('AC4 the Header tab shows the incoterm and the Item tab the origin', async () => {
    renderPage(glencore);
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(lineOf(header, 'Delivery terms')).toHaveTextContent(
      'FOB Port of Prony Bay, New Caledonia (Incoterms 2020)'
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    const item = screen.getByRole('tabpanel', { name: 'Item and quality' });
    expect(lineOf(item, 'Country of origin')).toHaveTextContent('New Caledonia (NC)');
  });

  it('AC4 shows Not set for a contract without them', async () => {
    renderPage({
      ...glencore,
      incoterm: null,
      incotermPlace: null,
      incotermVersion: null,
      items: [
        {
          ...(glencore.items[0] as ContractDetail['items'][number]),
          originCountry: null,
          originText: null,
        },
      ],
    });
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(lineOf(header, 'Delivery terms')).toHaveTextContent('Not set');
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    expect(
      lineOf(screen.getByRole('tabpanel', { name: 'Item and quality' }), 'Country of origin')
    ).toHaveTextContent('Not set');
  });

  it('AC4 edits the rule, the place, the version and the origin and sends them with the save', async () => {
    const { sent } = renderPage(glencore);
    await editLine('Delivery terms', async (box) => {
      await userEvent.selectOptions(within(box).getByLabelText('Incoterms rule'), 'CIF');
      const place = within(box).getByLabelText('Named place (as printed)');
      await userEvent.clear(place);
      await userEvent.type(place, 'Rotterdam');
      await userEvent.selectOptions(within(box).getByLabelText('Incoterms version'), '2010');
    });
    expect(
      lineOf(screen.getByRole('tabpanel', { name: 'Header' }), 'Delivery terms')
    ).toHaveTextContent('CIF Rotterdam (Incoterms 2010)');
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    await editLine('Country of origin', async (box) => {
      await userEvent.selectOptions(within(box).getByLabelText('Country of origin'), 'ID');
      const printed = within(box).getByLabelText('Origin as printed');
      await userEvent.clear(printed);
      await userEvent.type(printed, 'Indonesia');
    });
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(sent[0]).toMatchObject({
      incoterm: 'CIF',
      incotermPlace: 'Rotterdam',
      incotermVersion: '2010',
    });
    expect(sent[0]?.items[0]).toMatchObject({ originCountry: 'ID', originText: 'Indonesia' });
  });

  it('AC4 an error on the incoterm belongs to the Header tab, one on the origin to the Item tab', () => {
    expect(errorTab('incoterm')).toBe('details');
    expect(errorTab('incotermPlace')).toBe('details');
    expect(errorTab('items.0.originCountry')).toBe('item');
    expect(errorTab('originCountry')).toBe('item');
    expect(tabOfError('incoterm')).toBe('details');
    expect(tabOfError('items.0.originCountry')).toBe('item');
    expect(tabOfError('originText')).toBe('item');
  });
});
