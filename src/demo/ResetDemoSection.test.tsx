// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Settings from '../routes/settings';
import { ResetDemoSection } from './ResetDemoSection';
import { resetKeeps, resetRemoves } from './reset-rules';

afterEach(cleanup);

function renderSettings(isAdmin: boolean, action?: () => unknown) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: Settings,
        action,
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

describe('Reset demo data: after confirming', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function confirmReset(response: Response) {
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);
    const { action } = await import('../routes/settings');
    renderSettings(true, action as () => unknown);
    await userEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset demo data' }));
    expect(fetchMock).toHaveBeenCalledWith('/api/settings/reset-demo', expect.anything());
  }

  it('AC1 closes the dialog and confirms the reset when it succeeded', async () => {
    await confirmReset(Response.json({ ok: true, removedFiles: 0 }));
    expect(await screen.findByRole('status')).toHaveTextContent('Demo data reset');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('AC2 keeps the dialog open with the server message when the reset is refused', async () => {
    await confirmReset(
      Response.json(
        {
          error: 'conflict',
          message: 'Only the demo organisation can be reset',
          issues: { resetDemo: 'Only the demo organisation can be reset' },
        },
        { status: 409 }
      )
    );
    const dialog = screen.getByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Only the demo organisation can be reset'
      )
    );
    expect(screen.queryByRole('status')).toBeNull();
  });
});
