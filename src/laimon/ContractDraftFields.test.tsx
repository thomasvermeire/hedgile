// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { confirmBody } from './confirm-form';
import { ConfirmDocumentFields, emptyOptions, type ConfirmOptions } from './ConfirmDocumentFields';
import { fixtureResponse } from './specimens';

afterEach(cleanup);

const options = {
  ...emptyOptions,
  vendors: [{ id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' }],
  vendorMatch: {
    status: 'matched' as const,
    partner: { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' },
  },
  materials: [
    { id: 'mat_m0001', code: 'M-0001', name: 'Intermediate Product of Nickel Metallurgy' },
  ],
  references: [
    { id: 'ref_lme_ni_cash', metal: 'Nickel', name: 'LME Nickel Cash Settlement' },
    { id: 'ref_mb_co_mbll', metal: 'Cobalt', name: 'Metal Bulletin Low Grade Low (MBLL)' },
  ],
} as unknown as ConfirmOptions;

function renderForm() {
  return render(
    <MemoryRouter>
      <form aria-label="the form">
        <ConfirmDocumentFields
          kind="purchase_contract"
          fields={fixtureResponse('purchase_contract')}
          links={null}
          options={options}
          errors={{}}
          hasFile
        />
      </form>
    </MemoryRouter>
  );
}

const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const values = (label: string) =>
  screen.getAllByLabelText(label).map((e) => (e as HTMLInputElement).value);

describe('the contract confirm form', () => {
  it('AC2: shows every contract field, pre-filled from the draft', () => {
    renderForm();
    expect(value('Our contract number (the buyer’s reference)')).toBe('P118317');
    expect(value('Their reference (the seller’s contract number)')).toBe('54917731');
    expect(value('Start date')).toBe('18 Nov 2018');
    expect(value('End date')).toBe('30 Apr 2019');
    expect(value('Delivery date')).toBe('15 Dec 2018');
    expect(value('Expected delivery month (YYYY-MM)')).toBe('2018-12');
    expect(value('Expected shipment month (YYYY-MM)')).toBe('');
    expect(value('Quantity')).toBe('355');
    expect(value('Unit')).toBe('mt');
    expect(value('Quantity basis')).toBe('contained_metal');
    expect(value('Element of the contained metal')).toBe('Ni');
    expect(value('Tolerance %')).toBe('20');
    expect(value('Tolerance option holder')).toBe('');
    expect(value('Provisional %')).toBe('90');
    expect(value('Payment days, provisional invoice')).toBe('');
    expect(value('Payment days, final invoice')).toBe('');
    expect(value('Currency')).toBe('USD');
    expect(value('Material')).toBe('mat_m0001');
    expect(values('Charge name')).toEqual(['Shipping and handling', 'Treatment']);
    expect(values('Unit cost')).toEqual(['-80', '-35']);
    expect(values('Unit basis')).toEqual(['WMT', 'WMT']);
    expect(values('Metal reference')).toEqual([
      'ref_lme_ni_cash',
      'ref_lme_ni_cash',
      'ref_mb_co_mbll',
      'ref_mb_co_mbll',
    ]);
    expect(values('Kind')).toEqual(['provisional', 'final', 'provisional', 'final']);
    expect(values('Payable %')).toEqual(['70', '70', '46', '46']);
    expect(values('Days (n)')).toEqual(['10', '10', '4', '4']);
    expect(values('Months after (M+)')).toEqual(['0', '1', '0', '1']);
    expect(screen.queryByLabelText('Element')).toBeNull();
  });

  it('AC2: charge, pricing and analysis lines can be added and removed', () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add charge' }));
    expect(screen.getAllByLabelText('Charge name')).toHaveLength(3);
    fireEvent.change(screen.getAllByLabelText('Charge name')[2]!, {
      target: { value: 'Insurance' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove charge 1' }));
    expect(values('Charge name')).toEqual(['Treatment', 'Insurance']);

    fireEvent.click(screen.getByRole('button', { name: 'Add pricing line' }));
    expect(screen.getAllByLabelText('Metal reference')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Remove pricing line 5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove pricing line 1' }));
    expect(values('Kind')).toEqual(['final', 'provisional', 'final']);

    fireEvent.click(screen.getByRole('button', { name: 'Add analysis line' }));
    fireEvent.change(screen.getByLabelText('Element'), { target: { value: 'H2O' } });
    fireEvent.change(screen.getByLabelText('Maximum %'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add analysis line' }));
    expect(screen.getAllByLabelText('Element')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove analysis line 2' }));
    expect(screen.getAllByLabelText('Element')).toHaveLength(1);

    // what is left is what the form sends, rows renumbered
    const form = new FormData(screen.getByRole('form', { name: 'the form' }) as HTMLFormElement);
    form.set('partnerId', 'bp_glencore');
    form.set('materialId', 'mat_m0001');
    const built = confirmBody('purchase_contract', form);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.body.charges).toMatchObject([{ name: 'Treatment' }, { name: 'Insurance' }]);
      expect(built.body.analysis).toEqual([{ element: 'H2O', min: '', max: '50' }]);
      const pricing = (built.body.items as { pricing: { kind: string }[] }[])[0]!.pricing;
      expect(pricing.map((p) => p.kind)).toEqual(['final', 'provisional', 'final']);
    }
  });

  it('AC2: each metal needs a final pricing line, the provisional line is optional', () => {
    renderForm();
    expect(screen.queryByRole('alert')).toBeNull();
    // Cobalt: remove its final line (the 4th), leaving only a provisional one
    fireEvent.click(screen.getByRole('button', { name: 'Remove pricing line 4' }));
    expect(screen.getByRole('alert').textContent).toMatch(
      /Each metal needs a final pricing line.*Missing for: Cobalt/
    );
    // and the form will not build a body
    const form = new FormData(screen.getByRole('form', { name: 'the form' }) as HTMLFormElement);
    const built = confirmBody('purchase_contract', form);
    expect(built.ok).toBe(false);
    // dropping the Cobalt provisional line as well leaves Nickel with both and Cobalt with none: fine
    fireEvent.click(screen.getByRole('button', { name: 'Remove pricing line 3' }));
    expect(screen.queryByRole('alert')).toBeNull();
    // a Nickel provisional line alone is not enough, a metal's final line is required
    fireEvent.click(screen.getByRole('button', { name: 'Remove pricing line 2' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Missing for: Nickel/);
    expect(within(screen.getByRole('alert')).queryByText(/Cobalt/)).toBeNull();
  });
  it('Dates: a draft date shows as 18 Nov 2018, is typed that way, and the confirm body still carries the ISO date', () => {
    renderForm();
    const start = screen.getByLabelText('Start date') as HTMLInputElement;
    expect(start.value).toBe('18 Nov 2018');
    expect(start.type).toBe('text');
    const form = () => screen.getByRole('form', { name: 'the form' }) as HTMLFormElement;
    const body = () => {
      const data = new FormData(form());
      data.set('partnerId', 'bp_glencore');
      data.set('materialId', 'mat_m0001');
      const built = confirmBody('purchase_contract', data);
      if (!built.ok) throw new Error('no body');
      return built.body;
    };
    expect(body()).toMatchObject({ startDate: '2018-11-18', endDate: '2019-04-30' });
    // typed the way it is shown
    fireEvent.change(start, { target: { value: '03 Dec 2018' } });
    expect(body()).toMatchObject({ startDate: '2018-12-03' });
    // not a date: the field says so and posts nothing for it
    fireEvent.change(start, { target: { value: 'soon' } });
    expect(screen.getByText('Enter a date such as 08 Dec 2026')).toBeTruthy();
    expect(new FormData(form()).get('startDate')).toBe('');
  });
});
