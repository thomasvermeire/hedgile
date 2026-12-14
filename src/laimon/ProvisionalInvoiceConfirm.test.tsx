// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { CallOff } from '../deliveries/deliveries';
import type { LinkResult } from '../linking/linking';
import { confirmBody } from './confirm-form';
import { ConfirmDocumentFields, emptyOptions, startChoice } from './ConfirmDocumentFields';
import { fixtureResponse } from './specimens';

afterEach(cleanup);

const contract = {
  id: 'con_1',
  number: 'PC000001',
  externalNumber: '54917731',
  ourReference: 'P118317',
  counterpartyReference: null,
  partnerId: 'bp_glencore',
  partnerName: 'Glencore International AG',
  status: 'open' as const,
};
const callOff = {
  id: 'co_1',
  contractId: 'con_1',
  number: 'PC000001/01',
  automatic: true,
  callOffDate: '2018-12-15',
} as unknown as CallOff;

function renderForm(links: LinkResult) {
  render(
    <MemoryRouter>
      <form aria-label="confirm">
        <ConfirmDocumentFields
          kind="provisional_invoice"
          fields={fixtureResponse('provisional_invoice')}
          links={links}
          options={{ ...emptyOptions, callOffs: [callOff] }}
          errors={{}}
          hasFile
        />
      </form>
    </MemoryRouter>
  );
  return () =>
    confirmBody(
      'provisional_invoice',
      new FormData(screen.getByRole('form', { name: 'confirm' }) as HTMLFormElement)
    );
}

const proposed = (delivery: boolean): LinkResult => ({
  status: 'proposed',
  contract,
  delivery: delivery
    ? {
        id: 'dlv_1',
        number: 'PC000001/01/1',
        contractId: 'con_1',
        contractNumber: 'PC000001',
        deliveryDate: '2018-12-14',
      }
    : null,
  settles: null,
  reasons: [],
});

describe('the provisional invoice confirm form (story 6b1d7e71)', () => {
  it('AC2 with no open delivery it starts on a new delivery under the contract call-off, never on none', () => {
    const body = renderForm(proposed(false));
    expect((screen.getByLabelText(/A new delivery/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Call-off') as HTMLInputElement).value).toBe('co_1');
    fireEvent.change(screen.getByLabelText('Delivery date'), { target: { value: '2018-12-15' } });
    fireEvent.blur(screen.getByLabelText('Delivery date'));
    const built = body();
    expect(built.ok && built.body).toMatchObject({
      contractId: 'con_1',
      deliveryChoice: 'new',
      callOffId: 'co_1',
      externalNumber: 'GLN-PI-2018-0412',
      invoiceDate: '2018-12-20',
      dueDate: '2018-12-25',
      currency: 'USD',
    });
  });

  it('AC2 the proposed delivery is preselected; the person may pick none instead', () => {
    const body = renderForm(proposed(true));
    expect((screen.getByLabelText(/A delivery of this contract/) as HTMLInputElement).checked).toBe(
      true
    );
    expect((screen.getByLabelText('Delivery') as HTMLInputElement).value).toBe('dlv_1');
    let built = body();
    expect(built.ok && built.body).toMatchObject({
      deliveryChoice: 'existing',
      deliveryId: 'dlv_1',
    });
    fireEvent.click(screen.getByLabelText('No delivery for now'));
    built = body();
    expect(built.ok && built.body.deliveryChoice).toBe('none');
    expect(built.ok && built.body.deliveryId).toBeUndefined();
    expect(screen.getByText('The invoice is saved without a delivery.')).toBeTruthy();
  });

  it('AC2 the form never starts unlinked', () => {
    expect(startChoice(0, false)).toBe('new');
    expect(startChoice(2, false)).toBe('existing');
    expect(startChoice(1, true)).toBe('existing');
  });

  // Story 6b1e8e06: the delivery proposed from the shipment references the invoice prints.
  const dlv = {
    id: 'dlv_2',
    number: 'PC000001/01/2',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    deliveryDate: '2019-01-20',
  };
  const blMatch = {
    field: 'blNumber' as const,
    label: 'B/L number',
    value: 'PRB-0412',
  };

  it('AC3 the confirm form preselects the delivery whose B/L number matches and says which field matched', () => {
    const body = renderForm({
      ...proposed(false),
      delivery: dlv,
      shipment: {
        printed: [blMatch],
        candidates: [{ deliveryId: 'dlv_2', deliveryNumber: 'PC000001/01/2', fields: [blMatch] }],
      },
    });
    expect((screen.getByLabelText('Delivery') as HTMLInputElement).value).toBe('dlv_2');
    expect(screen.getByTestId('shipment-match').textContent).toBe(
      'Proposed: delivery PC000001/01/2, because its B/L number PRB-0412 matches the invoice.'
    );
    const built = body();
    expect(built.ok && built.body).toMatchObject({
      deliveryChoice: 'existing',
      deliveryId: 'dlv_2',
    });
  });

  it('AC3 with no matching delivery the form preselects none of them and asks the person to choose', () => {
    renderForm({
      status: 'ask',
      asking: 'delivery',
      question: 'Which delivery of contract PC000001 is this document for?',
      reasons: [],
      contract,
      delivery: null,
      partner: { status: 'unknown' },
      openContracts: [contract],
      openDeliveries: [dlv],
      openProvisionalInvoices: [],
      shipment: { printed: [blMatch], candidates: [] },
    });
    expect((screen.getByLabelText(/A delivery of this contract/) as HTMLInputElement).checked).toBe(
      true
    );
    expect((screen.getByLabelText('Delivery') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('shipment-match').textContent).toMatch(
      /^No open delivery of this contract has the invoice's B\/L number PRB-0412\. Choose/
    );
  });
});
