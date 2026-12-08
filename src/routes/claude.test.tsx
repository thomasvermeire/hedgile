// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpMenu } from '../help/HelpMenu';
import { renderWithRouter } from '../help/test-support';
import { getHelpToolResult, helpTopic } from '../help/help';
import ClaudePage from './claude';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPage(configured: boolean, name: string | null = 'Anna Peeters') {
  const router = createMemoryRouter(
    [
      {
        path: '/claude',
        Component: ClaudePage,
        loader: () => ({
          status: { connectorUrl: 'http://x/mcp', configured },
          user: { name, email: 'anna@x.test' },
        }),
      },
    ],
    { initialEntries: ['/claude'] }
  );
  return render(<RouterProvider router={router} />);
}

function mockClipboard(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('the Claude page', () => {
  it('AC2: shows the connector address with a copy button that copies it', async () => {
    const writeText = mockClipboard();
    renderPage(true);
    const expected = `${window.location.origin}/mcp`;
    expect(await screen.findByText(expected)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy connector address' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expected));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('AC2: says Switched on or Not configured', async () => {
    renderPage(true);
    expect(await screen.findByText('Switched on')).toBeInTheDocument();
    cleanup();
    renderPage(false);
    expect(await screen.findByText('Not configured')).toBeInTheDocument();
    expect(screen.queryByText('Switched on')).toBeNull();
  });

  it('AC2: tells the person when copying is refused', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy connector address' }));
    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
  });

  it('AC3: the setup steps mention LaimonID and switching the connector on in each chat', async () => {
    renderPage(true);
    const steps = within(await screen.findByRole('region', { name: 'Setup steps' }));
    expect(steps.getByText(/sign in with LaimonID/i)).toBeInTheDocument();
    expect(steps.getByText(/EACH chat/)).toBeInTheDocument();
    expect(steps.getAllByRole('listitem')).toHaveLength(5);
  });

  it('AC4: both starter prompts can be copied, and the second shows the user own name', async () => {
    const writeText = mockClipboard();
    renderPage(true, 'Anna Peeters');
    const prompts = within(await screen.findByRole('region', { name: 'Starter prompts' }));
    const buttons = prompts.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(prompts.getByText(/Anna Peeters/)).toBeInTheDocument();
    for (const button of buttons) fireEvent.click(button);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[0]?.[0]).toBe('List the open purchase contracts in Hedgile.');
    expect(writeText.mock.calls[1]?.[0]).toContain('LME Nickel Cash Settlement');
    expect(writeText.mock.calls[1]?.[0]).toContain('Anna Peeters');
  });

  it('AC4: falls back to the email when the user has no name', async () => {
    renderPage(true, null);
    expect(await screen.findByText(/anna@x\.test/)).toBeInTheDocument();
  });

  it('AC5: the page, the ? menu and get_help show the same text', async () => {
    renderPage(true);
    const page = await screen.findByRole('heading', { name: 'Claude' });
    const main = page.parentElement as HTMLElement;
    for (const id of ['connect', 'claude']) {
      const result = getHelpToolResult({ topic: id });
      if (!('topic' in result)) throw new Error('expected a topic');
      // every bullet of the topic is on the page, word for word
      for (const bullet of result.topic.bullets) {
        expect(within(main).getByText(bullet)).toBeInTheDocument();
      }
    }
    const reconnect = helpTopic('claude')?.paragraphs.at(-1) ?? '';
    expect(within(main).getByText(reconnect)).toBeInTheDocument();
    cleanup();

    // the same topic in the ? menu
    renderWithRouter(<HelpMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    fireEvent.click(
      within(screen.getByRole('list', { name: 'Topics' })).getByRole('button', {
        name: /Connect Claude/,
      })
    );
    const menu = within(screen.getByRole('dialog', { name: 'Help topics' }));
    const connect = getHelpToolResult({ topic: 'connect' });
    if (!('topic' in connect)) throw new Error('expected a topic');
    for (const text of [...connect.topic.paragraphs, ...connect.topic.bullets]) {
      expect(menu.getByText(text)).toBeInTheDocument();
    }
  });
});

describe('the ? menu', () => {
  it('lists every help topic and shows its text', () => {
    renderWithRouter(<HelpMenu />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    const list = within(screen.getByRole('list', { name: 'Topics' }));
    expect(list.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(list.getByRole('button', { name: /Quality/ }));
    expect(screen.getByRole('heading', { name: 'Quality' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All topics' }));
    expect(screen.getByRole('list', { name: 'Topics' })).toBeInTheDocument();
  });
});
