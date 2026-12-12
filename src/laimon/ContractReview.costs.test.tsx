// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  confirmAndWait,
  confirmButton,
  confirmedBody,
  openTab,
  panelOf,
  pill,
  renderReview,
  reviewPage,
  sourcePanel,
  specimenFields,
  stubConfirm,
} from './review-test-support';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function ready() {
  const router = renderReview(reviewPage(specimenFields()));
  await screen.findByRole('heading', { name: /^New purchase contract/ });
  openTab(/Pricing conditions/);
  return router;
}

const section = () =>
  within(screen.getByRole('region', { name: 'Non-metal pricing conditions', hidden: true }));
const card = (name: string) => within(screen.getByRole('region', { name, hidden: true }));
const chargeRows = () =>
  card('Charges')
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell', { hidden: true })
        .map((c) => c.textContent)
        .slice(0, 5)
    );
const posted = (name: string) =>
  (panelOf('pricing-conditions').querySelector(`input[name="${name}"]`) as HTMLInputElement | null)
    ?.value;

describe('Contract review: non-metal pricing conditions', () => {
  it('E AC1: the Charges table has Charge, Effect, Amount, Currency and Basis, one row per charge, each with a pencil and a remove button', async () => {
    await ready();
    expect(
      screen.getByRole('heading', { name: 'Non-metal pricing conditions', hidden: true })
    ).toBeTruthy();
    expect(
      card('Charges')
        .getAllByRole('columnheader', { hidden: true })
        .map((h) => h.textContent)
        .filter(Boolean)
    ).toEqual(['Charge', 'Effect', 'Amount', 'Currency', 'Basis']);
    expect(chargeRows()).toEqual([
      ['Shipping and handling', '− Deduct', '80.00', 'USD', 'WMT'],
      ['Treatment', '− Deduct', '35.00', 'USD', 'WMT'],
    ]);
    expect(
      card('Charges').getByRole('button', { name: 'Edit Treatment', hidden: true })
    ).toBeTruthy();
    expect(
      card('Charges').getByRole('button', { name: 'Remove Treatment', hidden: true })
    ).toBeTruthy();
    // the form still posts the draft's signed cost under the old names
    expect(posted('charge.0.unitCost')).toBe('-80');
    expect(posted('charge.1.name')).toBe('Treatment');
    expect(posted('charge.1.unitBasis')).toBe('WMT');
    expect(posted('charge.1.currency')).toBe('USD');
  });

  it('E AC1: a positive cost reads as + Add and a charge per lb of a metal keeps the basis as the draft reads it', async () => {
    const fields = specimenFields({
      charges: {
        value: 'Bonus | 12.5 | lb Ni | USD\nHandling | -2 | DMT | USD',
        confidence: 0.9,
        evidence: 'Charges',
      },
    });
    renderReview(reviewPage(fields));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    openTab(/Pricing conditions/);
    expect(chargeRows()).toEqual([
      ['Bonus', '+ Add', '12.50', 'USD', 'LB NI'],
      ['Handling', '− Deduct', '2.00', 'USD', 'DMT'],
    ]);
    expect(posted('charge.0.unitCost')).toBe('12.5');
  });

  it('E AC2: the pencil opens one row for editing and Save posts the signed cost; Cancel changes nothing', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    fireEvent.click(card('Charges').getByRole('button', { name: 'Edit Treatment', hidden: true }));
    const row = card('Charges').getByLabelText('Amount') as HTMLInputElement;
    expect(row.value).toBe('35.00');
    // the other charge stays closed
    expect(card('Charges').getAllByLabelText('Amount')).toHaveLength(1);
    // Cancel keeps the old values
    fireEvent.click(card('Charges').getByRole('button', { name: 'Cancel' }));
    expect(chargeRows()[1]).toEqual(['Treatment', '− Deduct', '35.00', 'USD', 'WMT']);
    // Edit again: turn it into an addition of 40
    fireEvent.click(card('Charges').getByRole('button', { name: 'Edit Treatment', hidden: true }));
    fireEvent.change(card('Charges').getByLabelText('Effect'), { target: { value: 'add' } });
    fireEvent.change(card('Charges').getByLabelText('Amount'), { target: { value: '40' } });
    expect(card('Charges').getByText('add 40.00 USD per WMT')).toBeTruthy();
    fireEvent.click(card('Charges').getByRole('button', { name: 'Save' }));
    expect(chargeRows()[1]).toEqual(['Treatment', '+ Add', '40.00', 'USD', 'WMT']);
    await confirmAndWait(router);
    expect((confirmedBody(fetchMock).charges as unknown[])[1]).toEqual({
      name: 'Treatment',
      unitCost: '40',
      unitBasis: 'WMT',
      currency: 'USD',
    });
  });

  it('E AC2: the remove button takes the charge out of the posted body', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    fireEvent.click(
      card('Charges').getByRole('button', { name: 'Remove Shipping and handling', hidden: true })
    );
    expect(chargeRows()).toHaveLength(1);
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock).charges).toEqual([
      { name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ]);
  });

  it('E AC3: + Add charge opens one inline row that reads as a sentence; Cancel takes it away', async () => {
    await ready();
    fireEvent.click(card('Charges').getByRole('button', { name: '+ Add charge' }));
    expect(card('Charges').getAllByLabelText('Amount')).toHaveLength(1);
    expect(card('Charges').getByText('enter an amount')).toBeTruthy();
    fireEvent.change(card('Charges').getByLabelText('Charge'), { target: { value: 'Insurance' } });
    fireEvent.change(card('Charges').getByLabelText('Amount'), { target: { value: '35' } });
    expect(card('Charges').getByText('deduct 35.00 USD per WMT')).toBeTruthy();
    fireEvent.click(card('Charges').getByRole('button', { name: 'Cancel' }));
    expect(chargeRows()).toHaveLength(2);
    expect(card('Charges').queryByLabelText('Amount')).toBeNull();
  });

  it('E AC3: Save on a new charge adds a read-only row that is posted on confirm', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    fireEvent.click(card('Charges').getByRole('button', { name: '+ Add charge' }));
    fireEvent.change(card('Charges').getByLabelText('Charge'), { target: { value: 'Insurance' } });
    fireEvent.change(card('Charges').getByLabelText('Amount'), { target: { value: '35' } });
    fireEvent.click(card('Charges').getByRole('button', { name: 'Save' }));
    expect(chargeRows()[2]).toEqual(['Insurance', '− Deduct', '35.00', 'USD', 'WMT']);
    expect(card('Charges').queryByLabelText('Amount')).toBeNull();
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock).charges).toEqual([
      { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Insurance', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ]);
  });

  it('E AC4: the total deductions per basis stand under the table and follow the rows', async () => {
    await ready();
    expect(
      within(screen.getByRole('list', { name: 'Total deductions per basis', hidden: true }))
        .getAllByRole('listitem', { hidden: true })
        .map((li) => li.textContent)
    ).toEqual(['Total deductions per WMT: 115.00 USD']);
    // an added charge of 15 per WMT lowers the net deduction
    fireEvent.click(card('Charges').getByRole('button', { name: '+ Add charge' }));
    fireEvent.change(card('Charges').getByLabelText('Charge'), { target: { value: 'Bonus' } });
    fireEvent.change(card('Charges').getByLabelText('Effect'), { target: { value: 'add' } });
    fireEvent.change(card('Charges').getByLabelText('Amount'), { target: { value: '15' } });
    fireEvent.click(card('Charges').getByRole('button', { name: 'Save' }));
    expect(card('Charges').getByText('Total deductions per WMT: 100.00 USD')).toBeTruthy();
  });

  it('E AC5: fixed costs, freight reimbursement and its cap are read-only lines with a pencil and one pill', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    const costs = card('Fixed costs and other pricing conditions');
    for (const label of ['Fixed costs', 'Freight reimbursement', 'Freight reimbursement cap']) {
      expect(costs.getByText(label)).toBeTruthy();
      expect(costs.getByRole('button', { name: `Edit ${label}`, hidden: true })).toBeTruthy();
    }
    expect(costs.queryByRole('textbox', { hidden: true })).toBeNull();
    expect(costs.getAllByText('Not set')).toHaveLength(3);
    // one pill in the card header
    expect(
      within(
        screen.getByRole('region', {
          name: 'Fixed costs and other pricing conditions',
          hidden: true,
        })
      ).getAllByRole('button', { name: /^Source of/, hidden: true })
    ).toHaveLength(1);
    fireEvent.click(
      costs.getByRole('button', { name: 'Edit Freight reimbursement cap', hidden: true })
    );
    fireEvent.change(costs.getByLabelText('Freight reimbursement cap'), {
      target: { value: '5000' },
    });
    fireEvent.click(costs.getByRole('button', { name: 'Save' }));
    expect(costs.getByText('5000 USD')).toBeTruthy();
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock)).toMatchObject({ freightReimbursementCap: '5000' });
  });

  it('E AC5: the Charges card has its own pill, and the cost card says Laimon is not asked to read it', async () => {
    await ready();
    expect(pill('Charges').textContent).toContain('Laimon');
    fireEvent.click(pill('Fixed costs and other pricing conditions'));
    expect(pill('Fixed costs and other pricing conditions').textContent).toContain('Not in PDF');
    expect(within(sourcePanel()).getByText(/not asked to read/)).toBeTruthy();
  });

  it('E AC6: the review has three tabs and no Charges and limits tab', async () => {
    await ready();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Header',
      'Item and quality',
      'Pricing conditions',
    ]);
    expect(screen.queryByRole('tab', { name: /Charges and limits/ })).toBeNull();
    expect(document.getElementById('panel-charges')).toBeNull();
    // the costs are not on the Header tab
    expect(within(panelOf('details')).queryByLabelText('Fixed costs')).toBeNull();
  });

  it('E AC6: a server error on a charge opens the Pricing conditions tab on that row', async () => {
    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { 'charges.1.unitCost': 'Enter a number' } },
    });
    await ready();
    openTab(/Item and quality/);
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter a number')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: /Pricing conditions/ }).getAttribute('aria-selected')
    ).toBe('true');
    // only the second charge is open
    expect(card('Charges').getAllByLabelText('Amount')).toHaveLength(1);
    expect((card('Charges').getByLabelText('Charge') as HTMLInputElement).value).toBe('Treatment');
  });

  it('E AC6: a server error on fixed costs opens that line on the Pricing conditions tab', async () => {
    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { fixedCosts: 'Enter an amount' } },
    });
    await ready();
    openTab(/Item and quality/);
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter an amount')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: /Pricing conditions/ }).getAttribute('aria-selected')
    ).toBe('true');
    expect(section().getByLabelText('Fixed costs')).toBeTruthy();
  });

  it('E AC6: confirming without any edit posts the same charges and costs as before', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    await confirmAndWait(router);
    const body = confirmedBody(fetchMock);
    expect(body.charges).toEqual([
      { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ]);
    expect(body).not.toHaveProperty('fixedCosts');
    expect(body).not.toHaveProperty('freightReimbursementCap');
  });
});
