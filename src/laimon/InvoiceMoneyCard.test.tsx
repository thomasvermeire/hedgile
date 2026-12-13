// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InvoiceMoneyCard } from './InvoiceMoneyCard';
import { fixtureResponse } from './specimens';
import { normaliseFields } from './kinds.server';
import { extractionKinds } from './kinds';

afterEach(cleanup);

describe('InvoiceMoneyCard', () => {
  it('AC4 shows the metal lines, the charge lines (delivery costs on final invoice) and the totals read-only', () => {
    const fields = normaliseFields(
      extractionKinds.provisional_invoice!,
      fixtureResponse('provisional_invoice')
    );
    render(<InvoiceMoneyCard kind="provisional_invoice" fields={fields} />);
    const metals = within(screen.getByRole('table', { name: 'Metal price lines' }));
    expect(metals.getByText('2062642.65')).toBeTruthy();
    expect(metals.getByText('46.00%')).toBeTruthy();
    const charges = within(screen.getByRole('table', { name: 'Charge lines' }));
    expect(charges.getByText('-146149.76')).toBeTruthy();
    expect(charges.getByText('On final invoice')).toBeTruthy();
    expect(screen.getByText('2185755.86')).toBeTruthy();
    expect(screen.getByText('90%')).toBeTruthy();
    expect(screen.getByText('1967180.27')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('AC3 shows nothing for another kind and warns about a line it cannot read', () => {
    const fields = normaliseFields(extractionKinds.provisional_invoice!, {
      metalLines: { value: 'Ni | x', confidence: 0.9, evidence: null },
    });
    const { container, rerender } = render(
      <InvoiceMoneyCard kind="purchase_contract" fields={fields} />
    );
    expect(container.innerHTML).toBe('');
    rerender(<InvoiceMoneyCard kind="final_invoice" fields={fields} />);
    expect(screen.getByRole('alert').textContent).toMatch(/Metal line 1/);
  });
});
