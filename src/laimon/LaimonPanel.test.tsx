// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LaimonPanel } from './LaimonPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(props: { enabled: boolean }) {
  render(
    <MemoryRouter>
      <LaimonPanel {...props} />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Laimon' }));
}

describe('the Laimon panel', () => {
  it('AC2: with Laimon on, a question is sent to the chat API and the answer is shown', async () => {
    const fetchMock = vi.fn(
      async (..._args: unknown[]) =>
        new Response(JSON.stringify({ reply: 'Hello from Laimon' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    open({ enabled: true });
    fireEvent.change(screen.getByLabelText('Ask Laimon'), { target: { value: 'What is a lot?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Hello from Laimon')).toBeInTheDocument();
    expect(screen.getByText('What is a lot?')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/laimon/chat');
  });

  it('AC3: with Laimon off the panel says so in plain words, points to the Claude page and hides every Laimon-only action', () => {
    open({ enabled: false });
    const text = screen.getByText(/Laimon isn't available yet/);
    expect(text).toHaveTextContent('You can use Hedgile from Claude instead');
    expect(screen.getByRole('link', { name: 'Claude page' })).toHaveAttribute('href', '/claude');
    expect(document.body.textContent).not.toContain('ANTHROPIC_API_KEY');
    expect(document.body.textContent).not.toContain('admin');
    expect(screen.queryByLabelText('Ask Laimon')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    expect(screen.queryByText('Drop a PDF here')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose a PDF' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Draft a sales contract' })).toBeNull();
  });
});
