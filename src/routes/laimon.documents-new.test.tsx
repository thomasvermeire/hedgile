// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NewDocument, {
  documentSentence,
  formatSize,
  whenText,
  type WaitingDocument,
} from './laimon.documents-new';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const waiting: WaitingDocument[] = [
  {
    id: 'drf_aaa',
    filename: 'GLN-COA-2019-0052.pdf',
    size: 100,
    uploadedBy: 'Anna',
    uploadedByYou: false,
    uploadedAt: new Date(Date.now() - 10 * 60000).toISOString(),
  },
  {
    id: 'drf_bbb',
    filename: 'GLN-FI-2019-0187.pdf',
    size: 100,
    uploadedBy: 'Me',
    uploadedByYou: true,
    uploadedAt: new Date(Date.now() - 30 * 3600000).toISOString(),
  },
];

function renderPage(documents: WaitingDocument[] = []) {
  const router = createMemoryRouter(
    [{ path: '/laimon/documents/new', Component: NewDocument, loader: () => ({ documents }) }],
    { initialEntries: ['/laimon/documents/new'] }
  );
  render(<RouterProvider router={router} />);
}

const input = async () => (await screen.findByLabelText(/Drop a PDF here/)) as HTMLInputElement;
const zone = async () => (await input()).closest('label') as HTMLElement;
const pick = (el: HTMLInputElement, file: File) =>
  fireEvent.change(el, { target: { files: [file] } });
const pdf = (name = 'P118317.pdf') => new File(['%PDF-1.7\nx'], name, { type: 'application/pdf' });

function stubUpload(status = 201, body: unknown = { id: 'drf_new', filename: 'P118317.pdf' }) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('the New document page', () => {
  it('idle: shows the heading, the labelled PDF input, the kinds and the fine print', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Feed Hedgile a document' })).toBeTruthy();
    const el = await input();
    expect(el.type).toBe('file');
    expect(el.accept).toBe('application/pdf');
    expect(screen.getByText('Browse files')).toBeTruthy();
    for (const kind of [
      'Purchase contract',
      'Provisional invoice',
      'Final invoice',
      'Certificate of inspection',
      'Certificate of analysis',
    ]) {
      expect(screen.getByText(kind)).toBeTruthy();
    }
    expect(
      screen.getByText(/PDF only · up to 10 MB · stored once, attached when you confirm/)
    ).toBeTruthy();
  });

  it('drag-over: the text changes while a file is dragged over and back when it leaves', async () => {
    renderPage();
    const z = await zone();
    fireEvent.dragEnter(z);
    expect(screen.getByText('Let go, I’ve got it')).toBeTruthy();
    expect(z.className).toContain('is-over');
    fireEvent.dragLeave(z);
    expect(screen.getByText('Drop a PDF here')).toBeTruthy();
  });

  it('AC4: dropping a PDF uploads it once and shows the card with the sentence, steps and a working Copy', async () => {
    const fetchMock = stubUpload();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    renderPage();
    const z = await zone();
    fireEvent.drop(z, { dataTransfer: { files: [pdf()] } });
    expect(await screen.findByText('Got it. Over to Claude.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe('/api/laimon/documents');
    expect(screen.getByText('Read document drf_new in Hedgile and draft it.')).toBeTruthy();
    expect(screen.getByText('Check and confirm')).toBeTruthy();
    expect(screen.getByText(/The PDF is already attached/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(documentSentence('drf_new'));
    // Add another returns to the drop zone
    fireEvent.click(screen.getByRole('button', { name: 'Add another' }));
    expect(await screen.findByText('Drop a PDF here')).toBeTruthy();
  });

  it('AC1: a drop that holds no file (a link from a web page or mail) says so and uploads nothing', async () => {
    const fetchMock = stubUpload();
    renderPage();
    const z = await zone();
    fireEvent.dragEnter(z);
    fireEvent.drop(z, { dataTransfer: { files: [], items: [] } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/held no file/);
    expect(screen.getByText('Drop a PDF here')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AC2: a file given only through items (some browsers) is still uploaded', async () => {
    const fetchMock = stubUpload();
    renderPage();
    const z = await zone();
    const file = pdf();
    fireEvent.drop(z, {
      dataTransfer: { files: [], items: [{ kind: 'file', getAsFile: () => file }] },
    });
    expect(await screen.findByText('Got it. Over to Claude.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('AC3: Safari-style enter/leave pairs without relatedTarget keep the highlight until the drag really leaves', async () => {
    renderPage();
    const z = await zone();
    const child = z.querySelector('.newdoc__zone-text') as HTMLElement;
    fireEvent.dragEnter(z);
    expect(screen.getByText('Let go, I’ve got it')).toBeTruthy();
    // Moving onto a child: Safari fires enter on the child, then leave on the zone with no relatedTarget
    fireEvent.dragEnter(child);
    fireEvent.dragLeave(z, { relatedTarget: null });
    expect(screen.getByText('Let go, I’ve got it')).toBeTruthy();
    // Back out of the child and out of the zone
    fireEvent.dragLeave(child, { relatedTarget: null });
    expect(screen.getByText('Drop a PDF here')).toBeTruthy();
  });

  it('says so when the clipboard is not available', async () => {
    stubUpload();
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('no');
        },
      },
    });
    renderPage();
    pick(await input(), pdf());
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/Copying did not work here/)).toBeTruthy();
  });

  it('busy: shows an uploading state while the file is stored', async () => {
    let release: (r: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (release = r)))
    );
    renderPage();
    pick(await input(), pdf());
    expect(await screen.findByText('Storing your PDF…')).toBeTruthy();
    release(new Response(JSON.stringify({ id: 'drf_x', filename: 'a.pdf' }), { status: 201 }));
    expect(await screen.findByText('Got it. Over to Claude.')).toBeTruthy();
  });

  it('AC5: a non-PDF and a file over 10 MB are refused in the zone and nothing is sent', async () => {
    const fetchMock = stubUpload();
    renderPage();
    const el = await input();
    pick(el, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Only PDF documents can be attached'
    );
    const big = pdf('big.pdf');
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    pick(el, big);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('The PDF is larger than 10 MB')
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("AC5: the server's refusal and a server error are shown and the card does not appear", async () => {
    stubUpload(400, { error: 'invalid', issues: { file: 'Only PDF documents can be read' } });
    renderPage();
    pick(await input(), pdf());
    expect((await screen.findByRole('alert')).textContent).toBe('Only PDF documents can be read');
    expect(screen.queryByText('Got it. Over to Claude.')).toBeNull();
    stubUpload(500, { error: 'boom' });
    pick(await input(), pdf());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Nothing was saved/));
  });

  it('waiting list: shows the count and a card per document, and an empty state', async () => {
    renderPage(waiting);
    expect(await screen.findByText('Waiting for Claude')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('GLN-COA-2019-0052.pdf')).toBeTruthy();
    expect(screen.getByText(/drf_aaa · uploaded by Anna, 10 min ago/)).toBeTruthy();
    expect(screen.getByText(/drf_bbb · uploaded by you, yesterday/)).toBeTruthy();
    cleanup();
    renderPage([]);
    expect(await screen.findByText(/Nothing is waiting/)).toBeTruthy();
  });

  it('formats sizes and times', () => {
    expect(formatSize(412 * 1024)).toBe('412 KB');
    expect(formatSize(12)).toBe('12 B');
    expect(formatSize(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(whenText(new Date().toISOString())).toBe('just now');
  });
});
