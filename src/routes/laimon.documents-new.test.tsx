// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NewDocument, {
  documentSentence,
  formatSize,
  whenText,
  type DocumentsData,
  type DraftedDocument,
  type WaitingDocument,
} from './laimon.documents-new';
import { POLL_MS, type DocumentStatus } from '../laimon/document-state';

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

/** The page with a loader answering `data` (a list of waiting documents, or a function asked on every load). */
function renderPage(data: WaitingDocument[] | (() => DocumentsData) = []) {
  const loader = typeof data === 'function' ? data : () => ({ documents: data });
  const router = createMemoryRouter(
    [
      { path: '/laimon/documents/new', Component: NewDocument, loader },
      { path: '/laimon/drafts/:draftId', Component: () => <h1>Draft page</h1> },
    ],
    { initialEntries: ['/laimon/documents/new'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

const drafted = (id: string, more: Partial<DraftedDocument> = {}): DraftedDocument => ({
  id,
  filename: '1_Glencore_Sales_Contract_P118317_SPECIMEN.pdf',
  size: 100,
  uploadedBy: 'Me',
  uploadedByYou: true,
  uploadedAt: new Date(Date.now() - 3 * 3600000).toISOString(),
  kind: 'purchase_contract',
  kindLabel: 'Purchase contract (from the vendor)',
  hasFile: true,
  ...more,
});

const input = async () => (await screen.findByLabelText(/Drop a PDF here/)) as HTMLInputElement;
const zone = async () => (await input()).closest('label') as HTMLElement;
const pick = (el: HTMLInputElement, file: File) =>
  fireEvent.change(el, { target: { files: [file] } });
const pdf = (name = 'P118317.pdf') => new File(['%PDF-1.7\nx'], name, { type: 'application/pdf' });

const unread = (id = 'drf_new'): DocumentStatus => ({
  id,
  filename: 'P118317.pdf',
  kind: 'document',
  state: 'unread',
  readingVersion: null,
  readAt: null,
  readSource: null,
  objectId: null,
});

/**
 * The upload answers `body`; the page's status polls (GET /api/laimon/documents/<id>) answer what
 * `states()` returns at that moment (unread by default), so a test can move the draft along.
 */
function stubUpload(
  status = 201,
  body: unknown = { id: 'drf_new', filename: 'P118317.pdf' },
  states: () => DocumentStatus = () => unread()
) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? new Response(JSON.stringify(body), { status })
      : new Response(JSON.stringify(states()), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const uploads = (fetchMock: ReturnType<typeof stubUpload>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');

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
    expect(uploads(fetchMock)).toHaveLength(1);
    expect(uploads(fetchMock)[0]?.[0]).toBe('/api/laimon/documents');
    expect(screen.getByText('Read document drf_new in Hedgile and draft it.')).toBeTruthy();
    expect(screen.getByText('Check and confirm')).toBeTruthy();
    expect(screen.getByText(/The PDF is already attached/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy instruction for Claude' }));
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
    expect(uploads(fetchMock)).toHaveLength(1);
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
    fireEvent.click(await screen.findByRole('button', { name: 'Copy instruction for Claude' }));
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

  it('AC2: the open page switches to "Review contract" by itself within 5 seconds of Claude saving the draft', async () => {
    let now: DocumentStatus = unread();
    const fetchMock = stubUpload(201, undefined, () => now);
    renderPage();
    pick(await input(), pdf());
    expect(await screen.findByRole('button', { name: 'Copy instruction for Claude' })).toBeTruthy();
    const asked = () =>
      fetchMock.mock.calls.filter(([url]) => url === '/api/laimon/documents/drf_new');
    await waitFor(() => expect(asked().length).toBeGreaterThan(0));
    const before = asked().length;
    // Claude saves the draft: the next poll (every 3 s, so within 5 s) brings the new state
    now = {
      ...unread(),
      kind: 'purchase_contract',
      state: 'read',
      readingVersion: 1,
      readAt: '2026-12-11T14:05:00.000Z',
      readSource: 'claude',
    };
    // AC3: the button opens the review of that document's draft
    const link = await screen.findByRole('link', { name: 'Review contract' }, { timeout: 5000 });
    expect(asked().length).toBeGreaterThan(before);
    expect(link.getAttribute('href')).toBe('/laimon/drafts/drf_new');
    expect(screen.queryByRole('button', { name: 'Copy instruction for Claude' })).toBeNull();
    // AC7: when Claude read it, under the button
    expect(screen.getByText(/^Read by Claude · \d\d:\d\d$/)).toBeTruthy();
  }, 10000);

  it('AC4: once confirmed the page shows "Open contract" and stops asking', async () => {
    const confirmed: DocumentStatus = {
      ...unread(),
      kind: 'purchase_contract',
      state: 'confirmed',
      readingVersion: 1,
      readAt: '2026-12-11T14:05:00.000Z',
      readSource: 'claude',
      objectId: 'con_1',
    };
    const fetchMock = stubUpload(201, undefined, () => confirmed);
    renderPage();
    pick(await input(), pdf());
    const link = await screen.findByRole('link', { name: 'Open contract' });
    expect(link.getAttribute('href')).toBe('/process/purchasing/contracts/con_1');
    const asked = fetchMock.mock.calls.length;
    await new Promise((r) => setTimeout(r, 3500));
    expect(fetchMock.mock.calls.length).toBe(asked);
  }, 10000);

  it('AC6: a discarded draft shows a label and no action button', async () => {
    stubUpload(201, undefined, () => ({
      ...unread(),
      kind: 'purchase_contract',
      state: 'discarded',
      readingVersion: 1,
      readAt: '2026-12-11T14:05:00.000Z',
      readSource: 'claude',
    }));
    renderPage();
    pick(await input(), pdf());
    expect(await screen.findByText('Draft discarded')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Review|Open/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Copy/ })).toBeNull();
  });

  it('formats sizes and times', () => {
    expect(formatSize(412 * 1024)).toBe('412 KB');
    expect(formatSize(12)).toBe('12 B');
    expect(formatSize(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(whenText(new Date().toISOString())).toBe('just now');
  });

  it('drafted list: each read document has an Open draft button to its draft page', async () => {
    const router = renderPage(() => ({
      documents: [],
      drafted: [drafted('drf_0a13'), drafted('drf_chat', { filename: 'chat.pdf', hasFile: false })],
    }));
    expect(await screen.findByText('Drafted, ready to check')).toBeTruthy();
    expect(
      screen.getByText(
        /Purchase contract \(from the vendor\) · drf_0a13 · uploaded by you, 3 h ago/
      )
    ).toBeTruthy();
    expect(screen.getByText(/drf_chat · PDF to attach/)).toBeTruthy();
    const open = screen.getByRole('link', {
      name: 'Open draft 1_Glencore_Sales_Contract_P118317_SPECIMEN.pdf',
    });
    expect(open.getAttribute('href')).toBe('/laimon/drafts/drf_0a13');
    fireEvent.click(open);
    expect(await screen.findByRole('heading', { name: 'Draft page' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/laimon/drafts/drf_0a13');
  });

  it('drafted list: hidden when nothing is drafted', async () => {
    renderPage(waiting);
    expect(await screen.findByText('Waiting for Claude')).toBeTruthy();
    expect(screen.queryByText('Drafted, ready to check')).toBeNull();
    expect(screen.queryByRole('link', { name: /Open draft/ })).toBeNull();
  });

  it('while a document waits, the page loads again by itself and when the tab gets focus, and stops when none waits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let calls = 0;
      renderPage(() => {
        calls += 1;
        return calls < 3
          ? { documents: waiting, drafted: [] }
          : { documents: [], drafted: [drafted('drf_aaa')] };
      });
      expect(await screen.findByText('Waiting for Claude')).toBeTruthy();
      expect(calls).toBe(1);
      fireEvent.focus(window);
      await waitFor(() => expect(calls).toBe(2));
      // A poll that fires while the focus reload is still in flight is skipped by the router, so
      // advance poll by poll (never more than a few) until the third load has happened.
      for (let i = 0; i < 5 && calls < 3; i += 1) await vi.advanceTimersByTimeAsync(POLL_MS);
      await waitFor(() => expect(calls).toBe(3));
      expect(await screen.findByRole('link', { name: /Open draft/ })).toBeTruthy();
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
      expect(calls).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
