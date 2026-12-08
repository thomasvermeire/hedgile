// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROUNDING } from './decimal';
import { defaultUnitRows, type UnitChange } from './inputs';
import { UnitsPage } from './UnitsPage';

afterEach(cleanup);

const stone = { code: 'st', name: 'Stone', factor: '0.157473', base: false };

function admin(props: Partial<Parameters<typeof UnitsPage>[0]> = {}) {
  const router = createMemoryRouter(
    [{ path: '/settings/units', element: <UnitsPage isAdmin {...props} /> }],
    { initialEntries: ['/settings/units'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('Units of measure page', () => {
  it('AC2: kg is shown as the base unit with factor 1, without an input', () => {
    admin();
    const row = within(screen.getByRole('table')).getByText('kg').closest('tr')!;
    expect(within(row).getByText('1')).toBeTruthy();
    expect(within(row).getByText(/Base unit/)).toBeTruthy();
    expect(within(row).queryByRole('textbox')).toBeNull();
    expect(screen.getByLabelText('lb per 1 kg')).toHaveValue('2.20462262');
    expect(screen.getByLabelText('mt per 1 kg')).toHaveValue('0.001');
    expect(screen.queryByLabelText('kg per 1 kg')).toBeNull();
    expect(screen.queryByRole('button', { name: /remove|delete/i })).toBeNull();
  });

  it('AC1: the Means column reads the factor back and follows an edit; Save conversions and Save rules exist', () => {
    admin();
    expect(screen.getByText('1 kg = 2.20462262 lb')).toBeTruthy();
    expect(screen.getByText('1 mt = 1,000 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('lb per 1 kg'), { target: { value: '2' } });
    expect(screen.getByText('1 kg = 2 lb')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save conversions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save rules' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add unit' })).toBeTruthy();
  });

  it('AC1: the examples under the rounding fields update live', () => {
    admin();
    expect(screen.getByTestId('value-example').textContent).toBe('1234.56789 → 1,234.57');
    expect(screen.getByTestId('quantity-example').textContent).toBe('1234.56789 → 1,234.56789');
    fireEvent.change(screen.getByLabelText('Decimals for values'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Decimals for quantities'), { target: { value: '1' } });
    expect(screen.getByTestId('value-example').textContent).toBe('1234.56789 → 1,234.5679');
    expect(screen.getByTestId('quantity-example').textContent).toBe('1234.56789 → 1,234.6');
    expect(screen.getByTestId('tie-example').textContent).toContain('2.5 → 3');
    fireEvent.change(screen.getByLabelText('Ties'), { target: { value: 'half_even' } });
    expect(screen.getByTestId('tie-example').textContent).toBe('2.5 → 2 · 3.5 → 4 · -2.5 → -2');
    fireEvent.change(screen.getByLabelText('Ties'), { target: { value: 'half_down' } });
    expect(screen.getByTestId('tie-example').textContent).toBe('2.5 → 2 · 3.5 → 3 · -2.5 → -2');
  });

  it('AC3: a refused factor shows its message next to the unit', () => {
    admin({ errors: { lb: 'The factor must be above 0' } });
    expect(screen.getByText('The factor must be above 0')).toBeTruthy();
    expect(screen.getByLabelText('lb per 1 kg')).toHaveAttribute('aria-invalid', 'true');
  });

  it('AC4: an added unit appears in the converter dropdowns and converts', () => {
    admin({ view: { units: [...defaultUnitRows, stone], rounding: DEFAULT_ROUNDING } });
    const from = screen.getByLabelText('From');
    expect(
      within(from)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['kg', 'lb', 'mt', 'st']);
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '1' } });
    fireEvent.change(from, { target: { value: 'st' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'kg' } });
    expect(screen.getByTestId('units-result').textContent).toBe('6.35029');
  });

  it('AC1: the converter uses the saved settings (lb factor and quantity decimals)', () => {
    const units = defaultUnitRows.map((u) => (u.code === 'lb' ? { ...u, factor: '2' } : u));
    admin({ view: { units, rounding: { ...DEFAULT_ROUNDING, quantityDecimals: 2 } } });
    expect(screen.getByTestId('units-result').textContent).toBe('24,944.49');
  });

  it('AC5: a member sees the values read-only, without inputs or save buttons', () => {
    render(<UnitsPage view={{ units: defaultUnitRows, rounding: DEFAULT_ROUNDING }} />);
    expect(screen.getByText('2.20462262')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save|Add unit/ })).toBeNull();
    expect(screen.queryByLabelText('lb per 1 kg')).toBeNull();
    expect(
      screen.getByText(/Values are rounded to 2 decimals, and quantities to 5 decimals/)
    ).toBeTruthy();
  });

  it('AC6: Recent changes shows who, when, old and new value', () => {
    const changes: UnitChange[] = [
      {
        id: 'a1',
        at: '2026-12-08T09:30:00.000Z',
        action: 'unit.factor_changed',
        objectId: 'lb',
        userName: 'Hannah',
        userEmail: null,
        details: { code: 'lb', oldFactor: '2.20462262', newFactor: '2.2' },
      },
      {
        id: 'a2',
        at: '2026-12-08T09:31:00.000Z',
        action: 'parameter.changed',
        objectId: 'quantity_decimals',
        userName: null,
        userEmail: 'ann@x.test',
        details: { key: 'quantity_decimals', oldValue: 5, newValue: 3 },
      },
    ];
    admin({ changes });
    const recent = screen.getByRole('region', { name: 'Recent changes' });
    expect(within(recent).getByText(/lb factor: 2.20462262 → 2.2 per kg/)).toBeTruthy();
    expect(within(recent).getByText(/Hannah · 2026-12-08 09:30/)).toBeTruthy();
    expect(within(recent).getByText(/Quantity decimals: 5 → 3/)).toBeTruthy();
    expect(within(recent).getByText(/ann@x.test/)).toBeTruthy();
  });
});
