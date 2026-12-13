// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import Settings from '../routes/settings';
import { ResetDemoSection } from './ResetDemoSection';
import { resetKeeps, resetRemoves } from './reset-rules';

afterEach(cleanup);

function renderSettings(isAdmin: boolean) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: Settings,
        loader: () => ({
          organisation: { name: 'Hedgile', baseCurrency: 'USD' },
          testMode: false,
          members: [],
          isAdmin,
          editing: null,
          inviting: false,
        }),
      },
    ],
    { initialEntries: ['/'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('Reset demo data', () => {
  it('AC1: only an admin sees the Reset demo data button on Settings > General', async () => {
    renderSettings(true);
    expect(await screen.findByRole('button', { name: 'Reset demo data' })).toBeInTheDocument();
    cleanup();
    renderSettings(false);
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset demo data' })).toBeNull();
  });

  it('AC3: the confirmation dialog lists what is removed and what is kept, reading rules included', async () => {
    const router = createMemoryRouter([{ path: '/', Component: () => <ResetDemoSection /> }]);
    render(<RouterProvider router={router} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = screen.getByRole('dialog');
    const removed = within(within(dialog).getByRole('list', { name: 'Removed by the reset' }));
    const kept = within(within(dialog).getByRole('list', { name: 'Kept by the reset' }));
    expect(removed.getAllByRole('listitem')).toHaveLength(resetRemoves.length);
    for (const word of [
      /transactions/i,
      /pricing and hedging lines/i,
      /valuation runs/i,
      /prices after 31\/12\/2018/i,
      /drafts/i,
      /attachments/i,
    ]) {
      expect(removed.getByText(word)).toBeInTheDocument();
    }
    expect(kept.getAllByRole('listitem')).toHaveLength(resetKeeps.length);
    expect(kept.getByText(/users and members/i)).toBeInTheDocument();
    expect(kept.getByText(/audit trail/i)).toBeInTheDocument();
    expect(kept.getByText(/reading rules/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
