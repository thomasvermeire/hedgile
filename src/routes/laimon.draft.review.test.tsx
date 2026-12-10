// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyOptions } from '../laimon/ConfirmDocumentFields';
import { extractionKinds, type DraftFields } from '../laimon/kinds';
import { fixtureResponse } from '../laimon/specimens';
import LaimonDraft, { action } from './laimon.draft';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const options = {
  ...emptyOptions,
  vendors: [{ id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' }],
  vendorMatch: {
    status: 'matched' as const,
    partner: { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' },
  },
  materials: [
    { id: 'mat_m0001', code: 'M-0001', name: 'Intermediate Product of Nickel Metallurgy' },
  ],
  references: [
    { id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash Settlement' },
    { id: 'ref_co', metal: 'Cobalt', name: 'Metal Bulletin Low Grade Low (MBLL)' },
  ],
};

const NUMBER_QUOTE = 'YOUR REFERENCE NO P118317 (the vendor contract number)';
const QUANTITY_QUOTE = 'approximately 355 mt contained nickel';

function contractFields(): DraftFields {
  const fields = fixtureResponse('purchase_contract');
  return {
    ...fields,
    ourReference: { value: 'P118317', confidence: 0.97, evidence: NUMBER_QUOTE, page: 2 },
    quantity: { value: '355 mt', confidence: 0.72, evidence: QUANTITY_QUOTE, page: 4 },
    // The material is not in the PDF
    material: { value: null, confidence: 0, evidence: null },
  };
}

function page(kind: string, over: { hasFile?: boolean; fields?: DraftFields } = {}) {
  const info = extractionKinds[kind]!;
  return {
    draft: {
      id: 'drf_1',
      kind,
      status: 'draft',
      filename: 'contract.pdf',
      fields:
        over.fields ?? (kind === 'purchase_contract' ? contractFields() : fixtureResponse(kind)),
      hasFile: over.hasFile ?? true,
    },
    kindLabel: info.label,
    fieldLabels: info.fields,
    readings: [],
    comparison: null,
    links: null,
    options,
  };
}

function renderPage(data: ReturnType<typeof page>) {
  const router = createMemoryRouter(
    [
      {
        path: '/laimon/drafts/:draftId',
        Component: LaimonDraft as never,
        loader: () => data,
        action,
      },
      { path: '/process/purchasing/contracts/:contractId', element: <p>Contract overview</p> },
      { path: '/other', element: <p>Elsewhere</p> },
      { path: '/', element: <p>Home</p> },
    ],
    { initialEntries: ['/laimon/drafts/drf_1'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const confirmButton = () => screen.getByRole('button', { name: 'Confirm and save contract' });
const chip = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^Source of ${label}:`), hidden: true });
const panel = (id: string) => document.getElementById(`panel-${id}`) as HTMLElement;
const sidePanel = () => screen.getByRole('complementary', { name: 'Source' });

function stubFetch(redirectTo = '/process/purchasing/contracts/con_1') {
  const fetchMock = vi.fn(async (url: string) =>
    String(url).endsWith('/confirm')
      ? new Response(JSON.stringify({ id: 'con_1', redirectTo }), { status: 201 })
      : new Response(JSON.stringify({ ok: true }), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('a contract draft in review mode', () => {
  it('AC1: opens as the new-contract screen, with its tabs and sections, filled with what Laimon read', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    const tabs = within(screen.getByRole('tablist', { name: 'Contract terms' })).getAllByRole(
      'tab'
    );
    expect(tabs.map((t) => t.textContent)).toEqual([
      'Header',
      'Item and quality',
      'Pricing conditions',
    ]);
    expect(screen.getByRole('heading', { name: /^New purchase contract/ })).toBeTruthy();
    for (const title of [
      'Parties and references',
      'Dates',
      'Commercial terms',
      'Item',
      'Quality · contractual analysis',
      'Delivery maximum per container type',
      'Metal pricing conditions',
      'Non-metal pricing conditions',
    ]) {
      expect(screen.getByRole('heading', { name: title, hidden: true })).toBeTruthy();
    }
    // the header lines are read-only: hidden inputs hold what is posted, the dates read as 18 Nov 2018
    const posted = (name: string) =>
      (document.querySelector(`input[name="${name}"]`) as HTMLInputElement).value;
    expect(posted('partnerId')).toBe('bp_glencore');
    expect(posted('ourReference')).toBe('P118317');
    expect(posted('startDate')).toBe('2018-11-18');
    expect(posted('endDate')).toBe('2019-04-30');
    expect(screen.getByText('18 Nov 2018 → 30 Apr 2019')).toBeTruthy();
    expect(input('Quantity').value).toBe('355');
    expect(input('Unit').value).toBe('mt');
    expect(posted('currency')).toBe('USD');
    // The screen of the other kinds is not this one
    expect(screen.queryByText('Check what Laimon read')).toBeNull();
  });

  it('AC1: the charges, pricing lines and contractual analysis keep their rows and field names on their own tabs', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    // the charges are read-only lines of the Pricing conditions tab; hidden inputs keep their names
    const pricing = panel('pricing-conditions');
    const posted = (name: string) =>
      (pricing.querySelector(`input[name="${name}"]`) as HTMLInputElement).value;
    expect(['charge.0.name', 'charge.1.name'].map(posted)).toEqual([
      'Shipping and handling',
      'Treatment',
    ]);
    expect(posted('charge.0.unitCost')).toBe('-80');
    // the pricing lines are read-only; hidden inputs keep their rows and field names
    expect([0, 1, 2, 3].map((n) => posted(`pricing.${n}.metalReferenceId`))).toEqual([
      'ref_ni',
      'ref_ni',
      'ref_co',
      'ref_co',
    ]);
    const item = panel('item');
    expect(
      within(item).getByRole('button', { name: /^Source of Contractual analysis:/, hidden: true })
    ).toBeTruthy();
    expect(within(item).getByText('+ Add element')).toBeTruthy();
    // Each block has a chip of its own: the specimen has charges and pricing, no contractual analysis
    expect(chip('Charges').textContent).toContain('Laimon');
    expect(chip('Nickel pricing').textContent).toContain('Laimon');
    expect(chip('Cobalt pricing').textContent).toContain('Laimon');
    expect(chip('Contractual analysis').textContent).toBe('–Not in PDF');
  });

  it('AC1: the reading tools stay on the page below the contract form', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(screen.getByRole('region', { name: 'Teach me' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-read with current rules' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Correct a value' })).toBeTruthy();
  });

  it('AC4: the rule that shaped a value is shown with its source, on demand', async () => {
    const base = page('purchase_contract');
    renderPage({
      ...base,
      fieldRules: {
        ourReference: { id: 'rul_1', instruction: 'Our number is the buyer reference' },
      },
    } as ReturnType<typeof page>);
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(screen.queryByText(/Rule: Our number/)).toBeNull();
    fireEvent.click(chip('Parties and references'));
    expect(within(sidePanel()).getByText('Rule: Our number is the buyer reference')).toBeTruthy();
  });

  it('AC1: a draft that is not a contract still opens the old screen, without review mode', async () => {
    renderPage(page('proforma_invoice'));
    expect(await screen.findByText('Check what Laimon read')).toBeTruthy();
    expect(screen.queryByText(/Laimon filled this contract/)).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Source' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm and save' })).toBeTruthy();
  });

  it('AC2: the editable fields come first and no quote or confidence is shown until asked for', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(screen.queryByText(NUMBER_QUOTE)).toBeNull();
    expect(screen.queryByText(QUANTITY_QUOTE)).toBeNull();
    expect(screen.queryByText(/Confidence \d+%/)).toBeNull();
    expect(sidePanel().textContent).toContain('Select a source chip');
    // The form comes before the sources in the page
    const form = screen.getByRole('form', { name: 'Confirm this document' });
    expect(
      form.compareDocumentPosition(sidePanel()) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    fireEvent.click(chip('Parties and references'));
    expect(within(sidePanel()).getByText(NUMBER_QUOTE)).toBeTruthy();
    expect(screen.queryByText(QUANTITY_QUOTE)).toBeNull();
  });

  it('AC2: Show all sources lists every field with its value, confidence and quote, and hides them again', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(screen.getByRole('button', { name: 'Show all sources' }));
    const all = within(sidePanel()).getByRole('list', { name: 'Everything Laimon read' });
    expect(within(all).getAllByRole('listitem')).toHaveLength(
      Object.keys(extractionKinds.purchase_contract!.fields).length
    );
    expect(within(all).getByText(NUMBER_QUOTE)).toBeTruthy();
    expect(within(all).getByText(QUANTITY_QUOTE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide all sources' }));
    expect(screen.queryByText(NUMBER_QUOTE)).toBeNull();
  });

  it('AC3: a pill says read, to check or not in the PDF with a text and a glyph', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    const read = chip('Parties and references');
    expect(read.textContent).toMatch(/^✓Laimon · \d+%$/);
    expect(read.className).toContain('rv-chip--read');
    // The Item card has one pill: to check (the quantity is), with the average confidence of the
    // values read: quantity 72%, basis, element and tolerance 95%
    const check = chip('Item');
    expect(check.textContent).toBe('!Check · 89%');
    expect(check.className).toContain('rv-chip--check');
    // nothing was read for the contractual analysis: the line says Not set
    const missing = chip('Contractual analysis');
    expect(missing.textContent).toBe('–Not in PDF');
    expect(missing.className).toContain('rv-chip--missing');
  });

  it('AC3: a vendor that matches no master data is to check even when Laimon was sure of the name', async () => {
    const data = page('purchase_contract');
    data.options = { ...options, vendorMatch: { status: 'proposed' as never } as never };
    renderPage(data);
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(chip('Parties and references').textContent).toContain('Check');
  });

  it('AC4: clicking a chip shows the quote, the confidence and the page, and a link to the PDF at that page', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(chip('Item'));
    const panel = sidePanel();
    expect(within(panel).getByText(QUANTITY_QUOTE).tagName).toBe('MARK');
    expect(within(panel).getByText('Confidence 72%')).toBeTruthy();
    expect(within(panel).getByText('contract.pdf · page 4')).toBeTruthy();
    expect(within(panel).getByText('355 mt')).toBeTruthy();
    const links = within(panel).getAllByRole('link', { name: 'Open full PDF at this page' });
    const link = links.find((l) => l.getAttribute('href')?.endsWith('#page=4'));
    expect(link?.getAttribute('href')).toBe('/api/laimon/drafts/drf_1/file#page=4');
    expect(link?.getAttribute('target')).toBe('_blank');
    // The card pill is selected
    expect(chip('Item').getAttribute('aria-pressed')).toBe('true');
  });

  it('AC4: a reading without a page, or a value not in the PDF, says all pages were searched and links without a page', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(chip('Contractual analysis'));
    const panel = sidePanel();
    expect(within(panel).getByText('contract.pdf · Searched all pages')).toBeTruthy();
    expect(within(panel).getByText(/Laimon read:/).textContent).toContain('nothing');
    expect(
      within(panel).getByRole('link', { name: 'Open full PDF at this page' }).getAttribute('href')
    ).toBe('/api/laimon/drafts/drf_1/file');
    // The terms card holds read values whose reading has no page
    fireEvent.click(chip('Commercial terms'));
    expect(
      within(sidePanel()).getAllByText('contract.pdf · Searched all pages').length
    ).toBeGreaterThan(0);
    expect(
      within(sidePanel())
        .getAllByRole('link', { name: 'Open full PDF at this page' })
        .some((l) => l.getAttribute('href') === '/api/laimon/drafts/drf_1/file')
    ).toBe(true);
  });

  it('AC5: the banner names the PDF, counts what was read, to check and not in the PDF, and offers Open PDF and Replace PDF', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    const banner = screen.getByRole('region', { name: 'Where this contract comes from' });
    expect(banner.textContent).toContain('Laimon filled this contract from contract.pdf');
    // 13 fields: quantity is to check; material and any nulls are not in the PDF
    const fields = contractFields();
    const missing = Object.values(fields).filter((f) => f.value === null).length;
    const check = Object.values(fields).filter(
      (f) => f.value !== null && f.confidence < 0.85
    ).length;
    const read = Object.keys(fields).length - missing - check;
    expect(banner.textContent).toContain(
      `${read} read · ${check} to check · ${missing} not in PDF`
    );
    expect(within(banner).getByRole('link', { name: 'Open PDF' }).getAttribute('href')).toBe(
      '/api/laimon/drafts/drf_1/file'
    );
    expect(within(banner).getByText('Draft · not saved')).toBeTruthy();
    expect(screen.queryByTestId('draft-file-drop')).toBeNull();
    fireEvent.click(within(banner).getByRole('button', { name: 'Replace PDF' }));
    expect(screen.getByTestId('draft-file-drop')).toBeTruthy();
  });

  it('AC5: without a PDF there is no Open PDF link, the upload is offered and Confirm waits', async () => {
    renderPage(page('purchase_contract', { hasFile: false }));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(screen.queryByRole('link', { name: 'Open PDF' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open full PDF at this page' })).toBeNull();
    expect(screen.getByText('Browse for a PDF')).toBeTruthy();
    expect(screen.getByText(/Attach the PDF first/)).toBeTruthy();
    expect(confirmButton().hasAttribute('disabled')).toBe(true);
    fireEvent.click(chip('Item'));
    expect(within(sidePanel()).queryByRole('link')).toBeNull();
  });

  it('AC6: editing and choosing chips save nothing; Confirm posts the confirm body once', async () => {
    const fetchMock = stubFetch();
    const router = renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.change(input('Quantity'), { target: { value: '1000' } });
    fireEvent.change(input('Material'), { target: { value: 'mat_m0001' } });
    fireEvent.click(chip('Item'));
    fireEvent.click(screen.getByRole('button', { name: 'Show all sources' }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(confirmButton());
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/process/purchasing/contracts/con_1')
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/confirm');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({
      partnerId: 'bp_glencore',
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      currency: 'USD',
      items: [{ materialId: 'mat_m0001', quantity: '1000', unit: 'mt' }],
    });
    const body = JSON.parse(init.body as string) as {
      charges: { description: string }[];
      items: { pricing: unknown[] }[];
    };
    expect(body.charges).toHaveLength(2);
    expect(body.items[0]?.pricing).toHaveLength(4);
  });

  it('AC6: a server error stays on the page, on the tab and field it belongs to', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: 'invalid',
              issues: { 'items.0.materialId': 'Choose a material' },
            }),
            { status: 400 }
          )
      )
    );
    const router = renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Choose a material')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/laimon/drafts/drf_1');
    expect(input('Quantity').value).toBe('355');
    expect(
      screen.getByRole('tab', { name: /Item and quality/ }).getAttribute('aria-selected')
    ).toBe('true');
  });

  it('AC6: the bar counts what is left, and Ready to save appears when nothing is', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    await waitFor(() =>
      expect(document.querySelector('.rv-bar__summary')?.textContent).toContain(
        '1 field to check and 1 to fill in before saving'
      )
    );
    expect(document.querySelector('.rv-bar__summary')?.textContent).toContain('(Material)');
    // Fill the material and touch the quantity: nothing is left
    fireEvent.change(input('Material'), { target: { value: 'mat_m0001' } });
    fireEvent.change(input('Quantity'), { target: { value: '1500000' } });
    await waitFor(() =>
      expect(document.querySelector('.rv-bar__summary')?.textContent).toBe('Ready to save')
    );
  });

  it('AC6: Discard draft asks first; cancelling posts nothing, confirming posts /discard', async () => {
    const fetchMock = stubFetch();
    const router = renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    let dialog = screen.getByRole('dialog', { name: 'Discard this draft?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    dialog = screen.getByRole('dialog', { name: 'Discard this draft?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard draft' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/discard');
    expect(init.method).toBe('POST');
  });

  it('AC6: leaving a changed form asks first; Stay keeps the page, Leave goes on', async () => {
    const router = renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.change(input('Quantity'), { target: { value: '5' } });
    await router.navigate('/other');
    const prompt = await screen.findByRole('alertdialog', { name: 'Leave this page?' });
    expect(router.state.location.pathname).toBe('/laimon/drafts/drf_1');
    fireEvent.click(within(prompt).getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(router.state.location.pathname).toBe('/laimon/drafts/drf_1');
    expect(input('Quantity').value).toBe('5');

    await router.navigate('/other');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Leave without saving',
      })
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/other'));
  });

  it('AC6: leaving an untouched form does not ask, and the browser is not warned', async () => {
    const warn = vi.spyOn(window, 'addEventListener');
    const router = renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(warn.mock.calls.some(([type]) => String(type) === 'beforeunload')).toBe(false);
    await router.navigate('/other');
    await waitFor(() => expect(router.state.location.pathname).toBe('/other'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('AC6: a changed form warns the browser before the tab closes', async () => {
    const warn = vi.spyOn(window, 'addEventListener');
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.change(input('Quantity'), { target: { value: '5' } });
    await waitFor(() =>
      expect(warn.mock.calls.some(([type]) => String(type) === 'beforeunload')).toBe(true)
    );
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
  it('AC1: clicking the pill of the selected card again unselects it, the panel returns to its empty state', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(chip('Parties and references'));
    expect(chip('Parties and references').getAttribute('aria-pressed')).toBe('true');
    expect(within(sidePanel()).getByText(NUMBER_QUOTE)).toBeTruthy();
    fireEvent.click(chip('Parties and references'));
    expect(chip('Parties and references').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(NUMBER_QUOTE)).toBeNull();
    expect(sidePanel().textContent).toContain('Select a source chip');
  });

  it('AC2: pressing Escape unselects the current chip, and does nothing when none is selected', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(sidePanel().textContent).toContain('Select a source chip');
    fireEvent.click(chip('Parties and references'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(chip('Parties and references').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(NUMBER_QUOTE)).toBeNull();
  });

  it('AC3: the Source panel has a close button that unselects the chip, and only while one is selected', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(within(sidePanel()).queryByRole('button', { name: 'Close source' })).toBeNull();
    fireEvent.click(chip('Parties and references'));
    fireEvent.click(within(sidePanel()).getByRole('button', { name: 'Close source' }));
    expect(chip('Parties and references').getAttribute('aria-pressed')).toBe('false');
    expect(within(sidePanel()).queryByRole('button', { name: 'Close source' })).toBeNull();
  });

  it('AC4: clicking a different chip moves the selection to that field', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(chip('Commercial terms'));
    fireEvent.click(chip('Parties and references'));
    expect(chip('Commercial terms').getAttribute('aria-pressed')).toBe('false');
    expect(chip('Parties and references').getAttribute('aria-pressed')).toBe('true');
    expect(within(sidePanel()).getByText(NUMBER_QUOTE)).toBeTruthy();
  });

  it('B AC2: a long PDF file name is in the panel with the full name on hover, and the read value and quote wrap inside the card', async () => {
    const longName = `${'Glencore-sales-contract-P118317-'.repeat(6)}final-signed.pdf`;
    const data = page('purchase_contract');
    data.draft.filename = longName;
    renderPage(data);
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    fireEvent.click(chip('Parties and references'));
    const file = sidePanel().querySelector('.rv-panel__file') as HTMLElement;
    expect(file.getAttribute('title')).toBe(longName);
    expect(file.textContent).toContain(longName);
    expect(sidePanel().querySelector('.rv-read')).toBeTruthy();
    expect(sidePanel().querySelector('.rv-quote')).toBeTruthy();
    expect(sidePanel().querySelector('.rv-panel')).toBeTruthy();
  });
});
