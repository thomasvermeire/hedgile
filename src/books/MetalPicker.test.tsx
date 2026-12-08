// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joinNames, MetalPicker } from './MetalPicker';

afterEach(cleanup);

function show(activeSymbols: string[] = ['Ni', 'Co']) {
  const posted: FormData[] = [];
  const action = vi.fn(async ({ request }: { request: Request }) => {
    posted.push(await request.formData());
    return null;
  });
  const router = createMemoryRouter(
    [
      {
        path: '/settings/books',
        action,
        element: (
          <MetalPicker
            activeSymbols={activeSymbols}
            organisationName="Hedgile"
            baseCurrency="USD"
            closeTo="/settings/books"
          />
        ),
      },
    ],
    { initialEntries: ['/settings/books?pick'] }
  );
  render(<RouterProvider router={router} />);
  return { action, posted, router };
}

const metal = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('metal picker', () => {
  it('shows the title, the legend and the full table with the f-block markers', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Choose metals for the books' });
    for (const label of ['Active', 'Can be activated', 'Selected', 'Not a metal']) {
      expect(within(dialog).getByText(label)).toBeTruthy();
    }
    // 118 elements; the other buttons of the dialog are Cancel and Next.
    expect(within(dialog).getAllByRole('button').length).toBe(118 + 1);
    expect(within(dialog).getByText('57–71')).toBeTruthy();
    expect(within(dialog).getByText('89–103')).toBeTruthy();
    expect(within(dialog).getByText('Step 1 of 2 · Select')).toBeTruthy();
  });

  it('AC1: clicking a metal selects or unselects it and saves nothing', async () => {
    const { action } = show();
    const copper = metal('Copper');
    expect(copper).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(copper);
    expect(copper).toHaveAttribute('aria-pressed', 'true');
    expect(copper).toHaveClass('is-selected');
    await userEvent.click(metal('Zinc'));
    expect(screen.getByText('Selected: Copper, Zinc')).toBeTruthy();
    await userEvent.click(copper);
    expect(copper).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Selected: Zinc')).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
  });

  it('AC2: Next: review stays disabled until at least one metal is selected', async () => {
    show();
    const next = screen.getByRole('button', { name: 'Next: review' });
    expect(next).toBeDisabled();
    await userEvent.click(metal('Copper'));
    expect(next).toBeEnabled();
    await userEvent.click(metal('Copper'));
    expect(next).toBeDisabled();
  });

  it('AC3: the confirm step names the metals and the consequences; Confirm activation needs the box ticked', async () => {
    const { action } = show();
    await userEvent.click(metal('Copper'));
    await userEvent.click(metal('Zinc'));
    await userEvent.click(screen.getByRole('button', { name: 'Next: review' }));
    expect(screen.getByText('Step 2 of 2 · Confirm')).toBeTruthy();
    const panel = screen.getByRole('region', { name: 'Confirm activation' });
    expect(
      within(panel).getByRole('heading', { name: 'Add Copper and Zinc to the books of Hedgile?' })
    ).toBeTruthy();
    expect(within(panel).getByText(/Active from today, open-ended/)).toBeTruthy();
    expect(within(panel).getByText(/Base unit kg and base currency USD/)).toBeTruthy();
    expect(
      within(panel).getByText(/Market Data, contracts, the Metal Report and valuation runs/)
    ).toBeTruthy();
    expect(within(panel).getByText(/can't be undone, only ended/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm activation' });
    expect(confirm).toBeDisabled();
    // The table cannot be changed while confirming.
    expect(metal('Aluminium')).toBeDisabled();
    await userEvent.click(within(panel).getByRole('checkbox', { name: /I understand/ }));
    expect(confirm).toBeEnabled();
    expect(action).not.toHaveBeenCalled();
  });

  it('AC4: only Confirm activation posts the chosen symbols', async () => {
    const { action, posted } = show();
    await userEvent.click(metal('Copper'));
    await userEvent.click(metal('Zinc'));
    await userEvent.click(screen.getByRole('button', { name: 'Next: review' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /I understand/ }));
    expect(action).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm activation' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(posted[0]?.get('intent')).toBe('activate-many');
    expect(posted[0]?.getAll('symbol')).toEqual(['Cu', 'Zn']);
  });

  it('AC5: Back returns to the table with the selection kept; Cancel closes without changes', async () => {
    const { action, router } = show();
    await userEvent.click(metal('Copper'));
    await userEvent.click(screen.getByRole('button', { name: 'Next: review' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /I understand/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Step 1 of 2 · Select')).toBeTruthy();
    expect(metal('Copper')).toHaveAttribute('aria-pressed', 'true');
    expect(metal('Copper')).toBeEnabled();
    // Back asks for the confirmation again.
    await userEvent.click(screen.getByRole('button', { name: 'Next: review' }));
    expect(screen.getByRole('button', { name: 'Confirm activation' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    const cancel = screen.getByRole('link', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('href', '/settings/books');
    expect(action).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/settings/books');
  });

  it('AC6: active metals and non-metals cannot be selected', async () => {
    const { action } = show(['Ni', 'Co']);
    for (const name of ['Nickel', 'Cobalt', 'Oxygen', 'Silicon', 'Helium']) {
      expect(metal(name)).toBeDisabled();
      await userEvent.click(metal(name));
    }
    expect(metal('Nickel')).toHaveClass('is-active');
    expect(screen.getByRole('button', { name: 'Next: review' })).toBeDisabled();
    expect(action).not.toHaveBeenCalled();
  });

  it('joins metal names for the question', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Copper'])).toBe('Copper');
    expect(joinNames(['Copper', 'Zinc', 'Tin'])).toBe('Copper, Zinc and Tin');
  });
});
