// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createMemoryRouter,
  RouterProvider,
  useLoaderData,
  type ActionFunctionArgs,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractOverviewPage } from './ContractOverviewPage';
import type { ContractDetail } from './contracts';
import type { DocumentInfo } from './documents';
import type { ContractOverview } from './overview';

const contract = {
  id: 'con_1',
  direction: 'purchase',
  number: 'PC000001',
  partnerId: 'bp_glencore',
  partnerName: 'Glencore International AG',
  partnerNumber: 'V000001',
  startDate: '2019-01-01',
  endDate: '2019-12-31',
  currency: 'USD',
  status: 'open',
  systemDate: '2019-01-01T00:00:00Z',
  postingDate: '2019-01-01',
  externalNumber: null,
  counterpartyReference: null,
  ourReference: null,
  freightReimbursementCap: null,
  expectedDeliveryMonth: null,
  expectedShipmentMonth: null,
  paymentDaysProvisional: null,
  paymentDaysFinal: null,
  holdingTitleDate: null,
  provisionalPct: '90',
  spotExchangeRate: '1',
  deliveryDate: null,
  fixedCosts: null,
  freightReimbursement: null,
  charges: [],
  containerLimits: [],
  items: [],
} as unknown as ContractDetail;

const pdf = (id: string, filename: string): DocumentInfo => ({
  id,
  objectType: 'contract',
  objectId: 'con_1',
  filename,
  contentType: 'application/pdf',
  size: 5,
});

const overviewWith = (documents: DocumentInfo[]) =>
  ({
    contract,
    totals: { deliveries: 0, lots: 0, nwwKg: '0', ndwKg: '0', elements: [] },
    callOffs: [],
    deliveries: [],
    deliveryTotals: [],
    lots: [],
    inspectionLots: [],
    analyses: [],
    certificates: [],
    activeQuality: [],
    invoices: [],
    pricingLines: [],
    metalPricingLines: [],
    hedgingLines: [],
    changes: [],
    documents,
  }) as unknown as ContractOverview;

/** The documents the server holds; a successful upload adds one, the loader reads them again. */
let stored: DocumentInfo[] = [];
let posts: FormData[] = [];
let saves = 0;
let answer: () => Promise<Response>;

function Page() {
  const overview = useLoaderData<ContractOverview>();
  return (
    <ContractOverviewPage
      overview={overview}
      pickers={{ partners: [], materials: [], references: [] }}
    />
  );
}

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/process/purchasing/contracts/:contractId',
        loader: () => overviewWith(stored),
        element: <Page />,
        action: (_: ActionFunctionArgs) => {
          saves += 1;
          return null;
        },
      },
      { path: '/process/purchasing/contracts', element: <h1>The list</h1> },
    ],
    { initialEntries: ['/process/purchasing/contracts/con_1?tab=documents'] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const panel = () => screen.findByRole('tabpanel', { name: 'Documents' });
const attachButton = async () => within(await panel()).getByRole('button', { name: /Attach PDF/ });
const fileInput = () => screen.getByLabelText<HTMLInputElement>('PDF to attach');
const aPdf = () => new File(['%PDF-1.4'], 'contract.pdf', { type: 'application/pdf' });

beforeEach(() => {
  stored = [];
  posts = [];
  saves = 0;
  answer = () => {
    stored = [...stored, pdf('att_new', 'contract.pdf')];
    return Promise.resolve(json(201, { id: 'att_new' }));
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/documents' && init?.method === 'POST') {
        posts.push(init.body as FormData);
        return answer();
      }
      return Promise.resolve(json(200, {}));
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Contract Documents tab: attach a PDF', () => {
  it('AC1 the Documents tab has a "+ Attach PDF" button, also when no document is attached yet', async () => {
    renderPage();
    const tab = await panel();
    expect(tab).toHaveTextContent('No document attached.');
    expect(within(tab).getByRole('button', { name: '+ Attach PDF' })).toBeEnabled();
    // the file input posts nothing with the contract form
    expect(fileInput()).not.toHaveAttribute('name');
    expect(fileInput()).toHaveAttribute('accept', 'application/pdf,.pdf');
  });

  it('AC1 the button is there too when documents are already attached', async () => {
    stored = [pdf('att_1', 'first.pdf')];
    renderPage();
    expect(await attachButton()).toHaveTextContent('+ Attach PDF');
    expect(screen.getByTitle('first.pdf')).toBeInTheDocument();
  });

  it('AC2 choosing a PDF posts it to /api/documents for this contract, then lists and shows it without a reload', async () => {
    stored = [pdf('att_1', 'first.pdf')];
    const { router } = renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), aPdf());

    const tab = await panel();
    await screen.findByTitle('contract.pdf');
    expect(posts).toHaveLength(1);
    const sent = posts[0]!;
    expect(sent.get('objectType')).toBe('contract');
    expect(sent.get('objectId')).toBe('con_1');
    expect((sent.get('file') as File).name).toBe('contract.pdf');
    // the viewer opens the new file, not the older one
    expect(screen.getByTitle('contract.pdf')).toHaveAttribute('src', '/attachments/att_new');
    expect(screen.queryByTitle('first.pdf')).toBeNull();
    const listed = within(tab)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(listed).toEqual(['first.pdf (contract)', 'contract.pdf (contract)']);
    expect(router.state.location.pathname).toBe('/process/purchasing/contracts/con_1');
  });

  it('AC3 a file the server refuses shows its message on the tab and nothing is added', async () => {
    answer = () =>
      Promise.resolve(json(400, { error: 'invalid', issues: { file: 'Upload a PDF file' } }));
    renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), new File(['x'], 'notes.txt', { type: 'text/plain' }), {
      applyAccept: false,
    });
    const tab = await panel();
    expect(await within(tab).findByRole('alert')).toHaveTextContent('Upload a PDF file');
    expect(tab).toHaveTextContent('No document attached.');
    expect(within(tab).queryByText('notes.txt')).toBeNull();
    expect(await attachButton()).toBeEnabled();
  });

  it('AC3 a failure without a field message (e.g. too large for the server) shows a general message', async () => {
    answer = () => Promise.resolve(json(413, { error: 'Payload too large' }));
    renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), aPdf());
    const tab = await panel();
    expect(await within(tab).findByRole('alert')).toHaveTextContent(
      'The PDF could not be attached.'
    );
    expect(tab).toHaveTextContent('No document attached.');
  });

  it('AC4 attaching does not mark the contract as changed and does not submit the contract form', async () => {
    const { router } = renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), aPdf());
    await screen.findByTitle('contract.pdf');
    expect(saves).toBe(0);
    // leaving asks nothing: the page has no unsaved change
    await act(() => router.navigate('/process/purchasing/contracts'));
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('AC4 even a refused file (no reload that would reset the page) leaves the contract unchanged', async () => {
    answer = () =>
      Promise.resolve(json(400, { error: 'invalid', issues: { file: 'Upload a PDF file' } }));
    const { router } = renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), aPdf());
    await within(await panel()).findByRole('alert');
    expect(saves).toBe(0);
    await act(() => router.navigate('/process/purchasing/contracts'));
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('AC5 while the upload runs the button is disabled and says "Uploading…"', async () => {
    let finish: (r: Response) => void = () => undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        finish = (r) => {
          stored = [pdf('att_new', 'contract.pdf')];
          resolve(r);
        };
      });
    renderPage();
    await attachButton();
    await userEvent.upload(fileInput(), aPdf());
    const busy = within(await panel()).getByRole('button', { name: 'Uploading…' });
    expect(busy).toBeDisabled();
    finish(json(201, { id: 'att_new' }));
    await waitFor(async () => expect(await attachButton()).toHaveTextContent('+ Attach PDF'));
    expect(await attachButton()).toBeEnabled();
  });
});
