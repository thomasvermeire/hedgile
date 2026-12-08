// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ClaudePage from '../routes/claude';
import { HelpMenu } from './HelpMenu';
import { helpTopic, tours } from './help';
import { markTourDone, TOURS_DONE_KEY, toursDone } from './tours';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function Shell() {
  return (
    <>
      <HelpMenu />
      <Outlet />
    </>
  );
}

function renderApp() {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: Shell,
        children: [
          { index: true, element: <p>Home</p> },
          {
            path: 'claude',
            Component: ClaudePage,
            loader: () => ({
              status: { connectorUrl: 'http://x/mcp', configured: true },
              user: { name: 'Anna Peeters', email: 'anna@x.test' },
            }),
          },
          { path: 'settings', element: <nav data-tour="settings-nav">Settings</nav> },
        ],
      },
    ],
    { initialEntries: ['/'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

function openTours() {
  fireEvent.click(screen.getByRole('button', { name: 'Help' }));
  return within(screen.getByRole('list', { name: 'Tours' }));
}

describe('guided tours', () => {
  it('AC1: the ? menu lists the tours, with a tick only for the ones done', () => {
    markTourDone('connect');
    renderApp();
    const list = openTours();
    const items = list.getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(
      tours().map((t) => (t.id === 'connect' ? `✓ ${t.title}` : t.title))
    );
    expect(within(items[0]!).getByRole('img', { name: 'Done' })).toBeInTheDocument();
    expect(within(items[1]!).queryByRole('img', { name: 'Done' })).toBeNull();
  });

  it('AC1: a tour finished in the menu gets its tick, and it is remembered', async () => {
    renderApp();
    fireEvent.click(openTours().getByRole('button', { name: /Settings/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(toursDone()).toEqual(['settings']);
    expect(openTours().getByRole('img', { name: 'Done' })).toBeInTheDocument();
  });

  it('AC2: the Connect Claude tour walks the Claude page step by step', async () => {
    const router = renderApp();
    fireEvent.click(openTours().getByRole('button', { name: /Connect Claude/ }));
    const steps = helpTopic('connect')?.walkthrough ?? [];
    expect(steps.length).toBeGreaterThan(3);
    for (const [i, step] of steps.entries()) {
      const card = await screen.findByRole('dialog', { name: 'Tour: Connect Claude' });
      expect(within(card).getByText(step.text)).toBeInTheDocument();
      expect(
        within(card).getByText(new RegExp(`step ${i + 1} of ${steps.length}`))
      ).toBeInTheDocument();
      await waitFor(() => expect(router.state.location.pathname).toBe('/claude'));
      await waitFor(() =>
        expect(document.querySelector(`[data-tour="${step.target}"]`)).toHaveClass('tour-highlight')
      );
      // only the current element is highlighted
      expect(document.querySelectorAll('.tour-highlight')).toHaveLength(1);
      if (i < steps.length - 1) fireEvent.click(within(card).getByRole('button', { name: 'Next' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.queryByRole('dialog', { name: /Tour:/ })).toBeNull();
    expect(document.querySelector('.tour-highlight')).toBeNull();
    expect(toursDone()).toContain('connect');
  });

  it('AC2: Back goes to the previous step, and Close ends the tour without a tick', async () => {
    renderApp();
    fireEvent.click(openTours().getByRole('button', { name: /Connect Claude/ }));
    const card = await screen.findByRole('dialog', { name: 'Tour: Connect Claude' });
    const back = within(card).getByRole('button', { name: 'Back' });
    expect(back).toBeDisabled();
    fireEvent.click(within(card).getByRole('button', { name: 'Next' }));
    fireEvent.click(back);
    expect(within(card).getByText(/step 1 of/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: /Tour:/ })).toBeNull();
    expect(toursDone()).toEqual([]);
  });

  it('remembers a tour once and ignores unreadable storage', () => {
    markTourDone('connect');
    markTourDone('connect');
    expect(toursDone()).toEqual(['connect']);
    window.localStorage.setItem(TOURS_DONE_KEY, '{not json');
    expect(toursDone()).toEqual([]);
    window.localStorage.setItem(TOURS_DONE_KEY, '{"a":1}');
    expect(toursDone()).toEqual([]);
    expect(toursDone(null)).toEqual([]);
  });
});
