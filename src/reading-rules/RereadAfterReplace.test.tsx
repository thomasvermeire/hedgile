// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RereadButton, rereadAfterReplace } from './RereadButton';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('rereadAfterReplace', () => {
  it('reads the reread of the attach answer, and nothing when the PDF needs no reading', () => {
    expect(rereadAfterReplace({ ok: true, replaced: false, reread: null }, 1)).toBeNull();
    expect(rereadAfterReplace({ reread: { mode: 'laimon', version: 2, changed: 3 } }, 1)).toEqual({
      answer: { mode: 'laimon', version: 2, changed: 3 },
      readingsBefore: 1,
    });
    expect(rereadAfterReplace({ reread: { mode: 'claude', sentence: 'Read it' } }, 1)).toEqual({
      answer: { mode: 'claude', sentence: 'Read it' },
      readingsBefore: 1,
    });
    expect(rereadAfterReplace({ reread: { mode: 'failed', error: 'Laimon is down' } }, 1)).toEqual({
      answer: { mode: 'failed', error: 'Laimon is down' },
      readingsBefore: 1,
    });
  });
});

describe('the re-read panel after the PDF was replaced', () => {
  it('with Laimon: says the new PDF was read, as which version', () => {
    const { rerender } = render(
      <RereadButton draftId="drf_1" readingCount={1} laimonAvailable onChanged={vi.fn()} />
    );
    rerender(
      <RereadButton
        draftId="drf_1"
        readingCount={2}
        laimonAvailable
        onChanged={vi.fn()}
        started={{ answer: { mode: 'laimon', version: 2, changed: 3 }, readingsBefore: 1 }}
      />
    );
    expect(screen.getByText(/You replaced the PDF/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/version 2: 3 values changed/);
  });

  it('without Laimon: shows the sentence for Claude and waits for the reading, also after a re-mount', async () => {
    const onChanged = vi.fn();
    const started = {
      answer: { mode: 'claude' as const, sentence: 'Read document drf_1 in Hedgile again.' },
      readingsBefore: 1,
    };
    const { unmount } = render(
      <RereadButton
        draftId="drf_1"
        readingCount={1}
        onChanged={onChanged}
        pollMs={20}
        started={started}
      />
    );
    expect(screen.getByText('Read document drf_1 in Hedgile again.')).toBeTruthy();
    expect(screen.getByText(/read the new PDF/)).toBeTruthy();
    await waitFor(() => expect(onChanged.mock.calls.length).toBeGreaterThan(1));
    // Claude's reading arrives: the contract screen re-mounts with the new values, the wait is over
    unmount();
    const calls = onChanged.mock.calls.length;
    render(
      <RereadButton
        draftId="drf_1"
        readingCount={2}
        onChanged={onChanged}
        pollMs={20}
        started={started}
      />
    );
    expect(screen.getByText(/The new reading arrived/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 60));
    expect(onChanged.mock.calls.length).toBe(calls);
  });

  it('when Laimon failed: says the PDF is attached and how to read it', () => {
    render(
      <RereadButton
        draftId="drf_1"
        readingCount={1}
        laimonAvailable
        onChanged={vi.fn()}
        started={{
          answer: { mode: 'failed', error: 'Use Re-read to try again.' },
          readingsBefore: 1,
        }}
      />
    );
    expect(screen.getByRole('alert').textContent).toBe('Use Re-read to try again.');
  });
});
