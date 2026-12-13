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

describe('Details tab of the contract record page: contract terms', () => {
  it('AC2 a new contract shows every new field empty, never 0 or NaN', async () => {
    renderPage(null);
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    for (const label of [
      'Our contract number',
      'Delivery',
      'Shipment',
      'Holding title date',
      'Payment',
    ]) {
      expect(lineOf(header, label), label).toHaveTextContent('Not set');
    }
    expect(header.textContent).not.toMatch(/NaN|undefined|null/);
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    const item = screen.getByRole('tabpanel', { name: 'Item and quality' });
    // the quantity line is open on a new contract: its basis and element start empty
    for (const label of ['Quantity', 'Quantity basis', 'Element of the contained metal']) {
      expect((within(item).getByLabelText(label) as HTMLInputElement).value, label).toBe('');
    }
    expect(item.textContent).not.toMatch(/NaN|undefined|null/);
    await userEvent.click(screen.getByRole('tab', { name: 'Pricing conditions' }));
    const pricing = screen.getByRole('tabpanel', { name: 'Pricing conditions' });
    expect(lineOf(pricing, 'Freight reimbursement cap')).toHaveTextContent('Not set');
    expect(pricing.textContent).not.toMatch(/NaN|undefined|null/);
  });

  it('AC2 a saved contract without the new fields shows them as Not set', () => {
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
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    for (const label of ['Our contract number', 'Holding title date', 'Shipment', 'Payment']) {
      expect(lineOf(header, label), label).toHaveTextContent('Not set');
    }
    expect(header.textContent).not.toMatch(/NaN|undefined|null/);
  });

  it('AC3 shows every new field of the contract with its stored value', async () => {
    renderPage(glencore);
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(lineOf(header, 'Our contract number')).toHaveTextContent('54917731');
    expect(lineOf(header, 'Their contract number')).toHaveTextContent('P118317');
    expect(lineOf(header, 'Delivery')).toHaveTextContent('15 Dec 2018 · expected December 2018');
    expect(lineOf(header, 'Shipment')).toHaveTextContent('Expected January 2019');
    expect(lineOf(header, 'Payment')).toHaveTextContent(
      '5 days after the provisional invoice · 30 days after the final invoice'
    );
    expect(lineOf(header, 'Provisional invoice')).toHaveTextContent('90%');
    // dates are shown the way the list shows them
    expect(lineOf(header, 'Holding title date')).toHaveTextContent('20 Dec 2018');
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    const item = screen.getByRole('tabpanel', { name: 'Item and quality' });
    expect(lineOf(item, 'Quantity')).toHaveTextContent('355 mt contained Ni');
    expect(lineOf(item, 'Tolerance')).toHaveTextContent("± 20% · seller's option");
    await userEvent.click(screen.getByRole('tab', { name: 'Pricing conditions' }));
    const pricing = screen.getByRole('tabpanel', { name: 'Pricing conditions' });
    expect(lineOf(pricing, 'Freight reimbursement cap')).toHaveTextContent('12000');
  });

  it('AC3 edits every new field and sends it with the save', async () => {
    const { sent } = renderPage(glencore);
    await editLine('Our contract number', async (box) => {
      await userEvent.clear(within(box).getByLabelText('Our contract number'));
      await userEvent.type(within(box).getByLabelText('Our contract number'), '54917800');
    });
    await editLine('Delivery', async (box) => {
      const month = within(box).getByLabelText('Expected delivery month (YYYY-MM)');
      await userEvent.clear(month);
      await userEvent.type(month, '2019-02');
    });
    await editLine('Shipment', async (box) => {
      const month = within(box).getByLabelText('Expected shipment month (YYYY-MM)');
      await userEvent.clear(month);
      await userEvent.type(month, '2019-03');
    });
    await editLine('Payment', async (box) => {
      const prov = within(box).getByLabelText('Payment days, provisional invoice');
      await userEvent.clear(prov);
      await userEvent.type(prov, '7');
      await userEvent.clear(within(box).getByLabelText('Payment days, final invoice'));
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    await editLine('Quantity', async (box) => {
      await userEvent.selectOptions(within(box).getByLabelText('Quantity basis'), 'dry_product');
      await userEvent.clear(within(box).getByLabelText('Element of the contained metal'));
    });
    await editLine('Tolerance', async (box) => {
      await userEvent.selectOptions(within(box).getByLabelText('Tolerance option holder'), 'buyer');
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Pricing conditions' }));
    await editLine('Freight reimbursement cap', async (box) => {
      const cap = within(box).getByLabelText('Freight reimbursement cap');
      await userEvent.clear(cap);
      await userEvent.type(cap, '15000');
    });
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
    const card = screen.getByRole('region', { name: 'Nickel · LME Nickel Cash' });
    const rows = within(card).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Final');
    expect(rows[0]).toHaveTextContent(
      'Average of the month after the holding title certificate (M+1)'
    );
    expect(rows[1]).toHaveTextContent('Provisional');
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

  it('AC2 the Details tab shows the contract type and a changed type is posted', async () => {
    const { sent } = renderPage({ ...glencore, contractType: 'term' });
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(lineOf(header, 'Contract type')).toHaveTextContent('Term');
    await editLine('Contract type', async (box) => {
      await userEvent.selectOptions(within(box).getByLabelText('Contract type'), 'spot');
    });
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(sent[0]?.contractType).toBe('spot');
  });

  it('AC2 a contract with no type stated shows Not set and posts an empty type', async () => {
    const { sent } = renderPage({ ...glencore, contractType: null });
    const header = screen.getByRole('tabpanel', { name: 'Header' });
    expect(lineOf(header, 'Contract type')).toHaveTextContent('Not set');
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(sent[0]?.contractType).toBe('');
  });
});
