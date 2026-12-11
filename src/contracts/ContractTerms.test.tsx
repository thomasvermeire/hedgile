// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type ActionFunctionArgs } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Partner } from '../partners/partners';
import { ContractOverviewPage, NewContractPage } from './ContractOverviewPage';
import type { ContractPickers } from './ContractForm';
import type { ContractDetail } from './contracts';
import { errorTab, pricingRowRule } from './form-view';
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

const details = () => screen.getByRole('tabpanel', { name: 'Details' });
const field = (label: string) => within(details()).getByLabelText(label) as HTMLInputElement;

/** Every new field of the contract model, by its label on the Details tab. */
const NEW_FIELDS = [
  'Our contract number',
  'Expected delivery month',
  'Expected shipment month',
  'Holding title certificate date',
  'Quantity basis',
  'Contained metal element',
  'Tolerance option holder',
  'Days to pay the provisional invoice',
  'Days to pay the final invoice',
  'Freight reimbursement cap',
];

describe('Details tab of the contract record page: contract terms', () => {
  it('AC2 a new contract shows every new field empty, never 0 or NaN', () => {
    renderPage(null);
    for (const label of NEW_FIELDS) {
      const input = field(label);
      expect(input.value, label).toBe('');
    }
    expect(details().textContent).not.toMatch(/NaN|undefined|null/);
  });

  it('AC2 a saved contract without the new fields shows them empty', () => {
    renderPage({
      ...glencore,
      ourReference: null,
      freightReimbursementCap: null,
      expectedDeliveryMonth: null,
      expectedShipmentMonth: null,
      paymentDaysProvisional: null,
      paymentDaysFinal: null,
      holdingTitleDate: null,
      items: [
        {
          ...(glencore.items[0] as ContractDetail['items'][number]),
          toleranceOption: null,
          quantityBasis: null,
          quantityBasisElement: null,
        },
      ],
    });
    for (const label of NEW_FIELDS) expect(field(label).value, label).toBe('');
    expect(details().textContent).not.toMatch(/NaN|undefined|null/);
  });

  it('AC3 shows every new field of the contract with its stored value', () => {
    renderPage(glencore);
    expect(field('Our contract number').value).toBe('54917731');
    expect(field('Vendor contract number').value).toBe('P118317');
    expect(field('Expected delivery month').value).toBe('2018-12');
    expect(field('Expected shipment month').value).toBe('2019-01');
    expect(field('Quantity basis').value).toBe('contained_metal');
    expect(field('Contained metal element').value).toBe('Ni');
    expect(field('Tolerance option holder').value).toBe('seller');
    expect(field('Days to pay the provisional invoice').value).toBe('5');
    expect(field('Days to pay the final invoice').value).toBe('30');
    expect(field('Freight reimbursement cap').value).toBe('12000');
    expect(field('Provisional %').value).toBe('90');
    // dates are shown the way the list shows them
    expect(field('Holding title certificate date').value).toBe('20 Dec 2018');
    expect(field('Delivery date').value).toBe('15 Dec 2018');
  });

  it('AC3 edits every new field and sends it with the save', async () => {
    const { sent } = renderPage(glencore);
    await userEvent.clear(field('Our contract number'));
    await userEvent.type(field('Our contract number'), '54917800');
    await userEvent.clear(field('Expected delivery month'));
    await userEvent.type(field('Expected delivery month'), '2019-02');
    await userEvent.clear(field('Expected shipment month'));
    await userEvent.type(field('Expected shipment month'), '2019-03');
    await userEvent.selectOptions(field('Quantity basis'), 'dry_product');
    // the element belongs to contained metal only
    expect(field('Contained metal element')).toBeDisabled();
    await userEvent.selectOptions(field('Tolerance option holder'), 'buyer');
    await userEvent.clear(field('Days to pay the provisional invoice'));
    await userEvent.type(field('Days to pay the provisional invoice'), '7');
    await userEvent.clear(field('Days to pay the final invoice'));
    await userEvent.clear(field('Freight reimbursement cap'));
    await userEvent.type(field('Freight reimbursement cap'), '15000');
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(sent).toHaveLength(1);
    const body = sent[0];
    expect(body).toMatchObject({
      ourReference: '54917800',
      expectedDeliveryMonth: '2019-02',
      expectedShipmentMonth: '2019-03',
      paymentDaysProvisional: '7',
      paymentDaysFinal: '', // cleared: the server stores null
      freightReimbursementCap: '15000',
      holdingTitleDate: '2018-12-20',
    });
    expect(body?.items[0]).toMatchObject({
      quantityBasis: 'dry_product',
      quantityBasisElement: '',
      toleranceOption: 'buyer',
    });
  });

  it('AC3 an error on a new field belongs to the Details tab', () => {
    expect(errorTab('expectedDeliveryMonth')).toBe('details');
    expect(errorTab('paymentDaysFinal')).toBe('details');
    expect(errorTab('freightReimbursementCap')).toBe('details');
    expect(errorTab('items.0.quantityBasisElement')).toBe('details');
    expect(errorTab('items.0.toleranceOption')).toBe('details');
    expect(errorTab('items.0.pricing.1.kind')).toBe('pricing-conditions');
    expect(errorTab('items.0.pricing.0.qpEvent')).toBe('pricing-conditions');
    expect(errorTab('items.0.tolerancePct')).toBe('item');
  });

  it('AC4 pricing rows choose Final or Provisional, and the event with its M+ offset', async () => {
    const { sent } = renderPage(glencore);
    await userEvent.click(screen.getByRole('tab', { name: 'Pricing conditions' }));
    const rows = screen.getAllByRole('group', { name: /Nickel/ });
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByLabelText('Line')).toHaveValue('final');
    expect(within(rows[1] as HTMLElement).getByLabelText('Line')).toHaveValue('provisional');
    expect(within(rows[1] as HTMLElement).getByLabelText('Month follows')).toHaveValue('');
    expect(within(rows[0] as HTMLElement).getByLabelText('Month follows')).toHaveValue(
      'holding_title_certificate'
    );
    expect(within(rows[0] as HTMLElement).getByLabelText('Month offset (M+n)')).toHaveValue('1');
    expect(rows[0]?.textContent).toContain('Average of M+1 of the holding title certificate');
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(sent[0]?.items[0]?.pricing).toMatchObject([
      { qpEvent: 'holding_title_certificate', qpOffset: 1 },
      { kind: 'provisional', qpRule: 'first_n_business_days', qpN: 10 },
    ]);
    expect(
      pricingRowRule({
        qpRule: 'month_average',
        qpN: '',
        qpOffset: '2',
        qpMonth: '',
        qpEvent: 'delivery',
      })
    ).toBe('Average of M+2 of the delivery');
  });
});
