// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ParametersPage, type ParameterView } from './ParametersPage';

afterEach(cleanup);

const parameters: ParameterView[] = [
  {
    key: 'three_way_match_tolerance_pct',
    label: 'Three-way-match tolerance',
    hint: 'Largest deviation the three-way match accepts.',
    unit: '%',
    value: '5',
    default: '5',
    history: [
      {
        id: 'a1',
        at: '2026-12-08T10:00:00.000Z',
        userId: 'u1',
        userName: 'Thomas V.',
        userEmail: 't@x.test',
        oldValue: 10,
        newValue: 5,
      },
    ],
  },
  {
    key: 'receipt_deviation_threshold_pct',
    label: 'Goods receipt deviation threshold',
    hint: 'Goods receipt deviation that Laimon flags.',
    unit: '%',
    value: '10',
    default: '10',
    history: [],
  },
];

function renderPage(isAdmin: boolean, errors: Record<string, string> = {}) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <ParametersPage parameters={parameters} isAdmin={isAdmin} errors={errors} />,
      },
    ],
    { initialEntries: ['/'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('the compact Parameters page', () => {
  it('AC1: all parameters are rows of one table with hint, value and unit, default, last changed', async () => {
    renderPage(true);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    const row = within(table).getByRole('row', { name: /Three-way-match tolerance/ });
    expect(within(row).getByText('Largest deviation the three-way match accepts.')).toBeVisible();
    expect(within(row).getByRole('textbox', { name: 'Three-way-match tolerance' })).toHaveValue(
      '5'
    );
    expect(within(row).getByText('5 %')).toBeVisible();
    expect(within(row).getByText('08 Dec 2026 · Thomas V.')).toBeVisible();
    expect(screen.getByText('Default, never changed')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Units of measure' })).toHaveAttribute(
      'href',
      '/settings/units'
    );
  });

  it('AC2: Save changes and Discard are disabled until a value changes, with a count', async () => {
    renderPage(true);
    const save = await screen.findByRole('button', { name: 'Save changes' });
    const discard = screen.getByRole('button', { name: 'Discard' });
    expect(save).toBeDisabled();
    expect(discard).toBeDisabled();
    const first = screen.getByRole('textbox', { name: 'Three-way-match tolerance' });
    await userEvent.clear(first);
    await userEvent.type(first, '7');
    expect(save).toBeEnabled();
    expect(screen.getByText('1 unsaved change')).toBeVisible();
    const second = screen.getByRole('textbox', { name: 'Goods receipt deviation threshold' });
    await userEvent.clear(second);
    await userEvent.type(second, '12');
    expect(screen.getByText('2 unsaved changes')).toBeVisible();
  });

  it('AC3: an edited row is highlighted until it is discarded', async () => {
    renderPage(true);
    const input = await screen.findByRole('textbox', { name: 'Three-way-match tolerance' });
    const row = screen.getByRole('row', { name: /Three-way-match tolerance/ });
    expect(row).not.toHaveAttribute('data-edited');
    await userEvent.type(input, '5');
    expect(row).toHaveAttribute('data-edited', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(row).not.toHaveAttribute('data-edited');
    expect(input).toHaveValue('5');
  });

  it('AC4: history is folded and opens under the row', async () => {
    renderPage(true);
    const [toggle] = await screen.findAllByRole('button', { name: 'History' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/10 % → 5 %/)).toBeNull();
    await userEvent.click(toggle as HTMLElement);
    expect(screen.getByRole('button', { name: 'Hide history' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByText('08 Dec 2026 · 10 % → 5 % · Thomas V.')).toBeVisible();
    expect(screen.getByText('Default · 5 %')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Hide history' }));
    expect(screen.queryByText(/10 % → 5 %/)).toBeNull();
  });

  it('AC5: members see the table read-only, with no Save or Discard', async () => {
    renderPage(false);
    expect(
      await screen.findByRole('textbox', { name: 'Three-way-match tolerance' })
    ).toBeDisabled();
    expect(
      screen.getByRole('textbox', { name: 'Goods receipt deviation threshold' })
    ).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  });

  it('AC5: a refused value shows its message on that row and keeps the unsaved edit', async () => {
    renderPage(true, { receipt_deviation_threshold_pct: 'Must be more than 0' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Must be more than 0');
    const input = screen.getByRole('textbox', { name: 'Goods receipt deviation threshold' });
    await userEvent.clear(input);
    await userEvent.type(input, '0');
    expect(input).toHaveValue('0');
    expect(screen.getByText('1 unsaved change')).toBeVisible();
  });
});
