// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftFileDrop } from './DraftFileDrop';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(hasFile = false) {
  const onAttached = vi.fn();
  render(
    <DraftFileDrop draftId="drf_1" hasFile={hasFile} fileName="x.pdf" onAttached={onAttached} />
  );
  const input = screen.getByLabelText('Browse for a PDF') as HTMLInputElement;
  return { input, onAttached };
}

const pick = (input: HTMLInputElement, file: File) =>
  fireEvent.change(input, { target: { files: [file] } });

describe('the PDF drop zone on the draft page', () => {
  it('AC4: is a labelled file input that accepts PDFs, with a Browse button', () => {
    const { input } = setup();
    expect(input.type).toBe('file');
    expect(input.accept).toBe('application/pdf');
    expect(screen.getByText(/Drop the PDF here/)).toBeTruthy();
  });

  it('AC4: sends a PDF to the draft and tells the page', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { input, onAttached } = setup();
    pick(input, new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(onAttached).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/file');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('AC5: a file that is not a PDF is refused with a message and nothing is sent', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { input, onAttached } = setup();
    pick(input, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect(screen.getByRole('alert').textContent).toBe('Only PDF documents can be attached');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onAttached).not.toHaveBeenCalled();
  });

  it('AC5: a PDF over 10 MB is refused with a message and nothing is sent', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { input } = setup();
    const big = new File(['%PDF-'], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    pick(input, big);
    expect(screen.getByRole('alert').textContent).toBe('The PDF is larger than 10 MB');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("AC5: the server's refusal is shown and the page is not told it worked", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: 'invalid',
              issues: { file: 'Only PDF documents can be read' },
            }),
            { status: 400 }
          )
      )
    );
    const { input, onAttached } = setup();
    pick(input, new File(['fake'], 'a.pdf', { type: 'application/pdf' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Only PDF documents can be read')
    );
    expect(onAttached).not.toHaveBeenCalled();
  });

  it('says when a PDF is already attached', () => {
    render(<DraftFileDrop draftId="drf_1" hasFile fileName="x.pdf" onAttached={vi.fn()} />);
    expect(screen.getByText(/A PDF is attached \(x\.pdf\)/)).toBeTruthy();
  });

  it('AC1: with a PDF attached, View PDF opens the stored PDF in a new tab and is not the file picker', () => {
    render(<DraftFileDrop draftId="drf_1" hasFile fileName="x.pdf" onAttached={vi.fn()} />);
    const view = screen.getByRole('link', { name: 'View PDF' });
    expect(view.getAttribute('href')).toBe('/api/laimon/drafts/drf_1/file');
    expect(view.getAttribute('target')).toBe('_blank');
    expect(view.getAttribute('rel')).toContain('noopener');
    expect(view.className).toContain('button--primary');
    // the file picker is no longer behind the main action
    expect(screen.queryByLabelText('Browse for a PDF')).toBeNull();
    expect(view.closest('label')).toBeNull();
  });

  it('AC2: replacing is a separate secondary action, Replace PDF, and drag and drop still replaces', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onAttached = vi.fn();
    render(<DraftFileDrop draftId="drf_1" hasFile fileName="x.pdf" onAttached={onAttached} />);
    const replace = screen.getByLabelText('Replace PDF') as HTMLInputElement;
    expect(replace.type).toBe('file');
    expect(screen.getByText('Replace PDF').className).not.toContain('button--primary');
    pick(replace, new File(['%PDF-1.7'], 'b.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(onAttached).toHaveBeenCalledTimes(1));
    fireEvent.drop(screen.getByTestId('draft-file-drop'), {
      dataTransfer: { files: [new File(['%PDF-1.7'], 'c.pdf', { type: 'application/pdf' })] },
    });
    await waitFor(() => expect(onAttached).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      '/api/laimon/drafts/drf_1/file',
      '/api/laimon/drafts/drf_1/file',
    ]);
  });

  it('AC3: before a PDF is attached there is no View PDF, and Browse for a PDF is the file picker', () => {
    const { input } = setup(false);
    expect(input.type).toBe('file');
    expect(screen.queryByRole('link', { name: 'View PDF' })).toBeNull();
    expect(screen.queryByLabelText('Replace PDF')).toBeNull();
  });
});
