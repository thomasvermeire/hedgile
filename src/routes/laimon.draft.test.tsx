// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmBody } from '../laimon/confirm-form';
import { extractionKinds } from '../laimon/kinds';
import { emptyOptions } from '../laimon/ConfirmDocumentFields';
import { fixtureResponse } from '../laimon/specimens';
import type { LinkResult } from '../linking/linking';
import LaimonDraft, { action } from './laimon.draft';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const contract = {
  id: 'con_1',
  number: 'PC000001',
  externalNumber: 'P118317',
  counterpartyReference: null,
  partnerId: 'bp_glencore',
  partnerName: 'Glencore International AG',
  status: 'open' as const,
};
const delivery = {
  id: 'del_1',
  number: 'PC000001/01/1',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  deliveryDate: '2018-12-13',
};
const otherDelivery = {
  id: 'del_2',
  number: 'PC000002/01/1',
  contractId: 'con_2',
  contractNumber: 'PC000002',
  deliveryDate: '2019-02-01',
};
const provisional = {
  id: 'inv_1',
  number: 'PI000001',
  externalNumber: 'GLN-PI-2018-0412',
  contractId: 'con_1',
  deliveryId: 'del_1',
  amountDue: '1967180.27',
  currency: 'USD',
};

const proposed: LinkResult = {
  status: 'proposed',
  contract,
  delivery,
  settles: provisional,
  reasons: ['Reference P118317 is the number of contract PC000001.'],
};
const asking: LinkResult = {
  status: 'ask',
  asking: 'contract',
  question: 'Which contract of Glencore International AG is this document for?',
  reasons: ['No contract has the reference P118317.'],
  contract: null,
  delivery: null,
  partner: { status: 'unknown' },
  openContracts: [contract, { ...contract, id: 'con_2', number: 'PC000002', externalNumber: null }],
  openDeliveries: [delivery, otherDelivery],
  openProvisionalInvoices: [],
};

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
  references: [{ id: 'ref_lme_ni_cash', metal: 'Nickel', name: 'LME Nickel Cash' }],
  stages: [{ id: 'qs_fa', code: 'FA', name: 'Final analysis' }],
  customers: [{ id: 'bp_traxys_fe', number: 'C000001', name: 'Traxys Far East Limited' }],
  customerMatch: {
    status: 'matched' as const,
    partner: { id: 'bp_traxys_fe', number: 'C000001', name: 'Traxys Far East Limited' },
  },
};

function page(kind: string, over: { hasFile?: boolean; links?: LinkResult | null } = {}) {
  const info = extractionKinds[kind]!;
  return {
    draft: {
      id: 'drf_1',
      kind,
      status: 'draft',
      filename: `${kind}.pdf`,
      fields: fixtureResponse(kind),
      hasFile: over.hasFile ?? true,
    },
    kindLabel: info.label,
    fieldLabels: info.fields,
    readings: [],
    comparison: null,
    links:
      over.links === undefined
        ? kind === 'purchase_contract' || kind === 'sales_contract'
          ? null
          : proposed
        : over.links,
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
    ],
    { initialEntries: ['/laimon/drafts/drf_1'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

const input = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const confirmButton = () => screen.getByRole('button', { name: /^Confirm and save/ });

const confirmForms: [string, string, string, string][] = [
  ['purchase_contract', 'Our contract number', 'P118317', 'Vendor'],
  ['proforma_invoice', 'Invoice number', 'GLN-PI-2018-0412', 'Contract'],
  ['final_invoice', 'Invoice number', 'GLN-FI-2019-0187', 'Provisional invoice it settles'],
  ['certificate_of_inspection', 'Certificate number', 'MM/52651', 'Delivery'],
  ['certificate_of_analysis', 'Certificate number', 'GLN-COA-2019-0052', 'Delivery'],
];

describe('the confirm form on the draft page', () => {
  it.each(confirmForms)(
    'AC1: %s has a confirm form prefilled from the draft, and every field can be edited',
    async (kind, label, printed) => {
      renderPage(page(kind));
      if (kind === 'purchase_contract') {
        // the review screen shows its values read-only: the pencil opens the line
        fireEvent.click(await screen.findByRole('button', { name: `Edit ${label}`, hidden: true }));
      }
      const field = input(await screen.findByLabelText(label).then(() => label));
      expect(field.value).toBe(printed);
      fireEvent.change(field, { target: { value: 'EDITED' } });
      expect(field.value).toBe('EDITED');
      expect(confirmButton().hasAttribute('disabled')).toBe(false);
      // Every input of the form is enabled, so the user can change it
      const form = screen.getByRole(kind === 'purchase_contract' ? 'form' : 'region', {
        name: 'Confirm this document',
      });
      const controls = form.querySelectorAll('input:not([type=hidden]), select, textarea');
      // the contract review has read-only lines: only the open ones hold controls
      expect(controls.length).toBeGreaterThan(kind === 'purchase_contract' ? 0 : 5);
      expect([...controls].every((c) => !(c as HTMLInputElement).disabled)).toBe(true);
    }
  );

  it('AC1: the contract form starts with the specimen figures, the vendor and the material', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    // The header lines are read-only (hidden inputs hold what is posted); dates read as 18 Nov 2018
    const posted = (name: string) =>
      (document.querySelector(`input[name="${name}"]`) as HTMLInputElement | null)?.value;
    expect(posted('partnerId')).toBe('bp_glencore');
    expect(posted('startDate')).toBe('2018-11-18');
    expect(posted('endDate')).toBe('2019-04-30');
    expect(screen.getByText('18 Nov 2018 → 30 Apr 2019')).toBeTruthy();
    expect(screen.getByText('Glencore International AG · V000001')).toBeTruthy();
    expect(posted('quantity')).toBe('355');
    expect(posted('unit')).toBe('mt');
    expect(posted('currency')).toBe('USD');
    expect(posted('materialId')).toBe('mat_m0001');
    expect(screen.getByText('355 mt contained Ni')).toBeTruthy();
    // the pencil of the vendor line says which vendor Laimon linked
    fireEvent.click(screen.getByRole('button', { name: 'Edit Vendor', hidden: true }));
    expect(screen.getByText(/Glencore International AG is the vendor Laimon linked/)).toBeTruthy();
  });

  it('AC2 a sales contract draft opens the confirm form with the customer, our / their numbers, delivery terms and origin', async () => {
    renderPage(page('sales_contract'));
    await screen.findByLabelText('Customer');
    expect(input('Customer').value).toBe('bp_traxys_fe');
    expect(screen.getByText(/Traxys Far East Limited is the customer Laimon linked/)).toBeTruthy();
    expect(input(/^Our contract number/).value).toBe('S118360');
    expect(input(/^Their reference \(the buyer/).value).toBe('TFE-PO-2018-0071');
    expect(input('Incoterms rule').value).toBe('CIF');
    expect(input('Named place (as printed)').value).toBe('Shanghai, China');
    expect(input('Incoterms version').value).toBe('2020');
    expect(input('Country of origin').value).toBe('NC');
    expect(input('Origin as printed').value).toBe('New Caledonia');
    const form = screen.getByRole('region', { name: 'Confirm this document' }).closest('form')!;
    const built = confirmBody('sales_contract', new FormData(form));
    expect(built.ok, JSON.stringify(built)).toBe(true);
    if (!built.ok) return;
    expect(built.body).toMatchObject({
      partnerId: 'bp_traxys_fe',
      ourReference: 'S118360',
      externalNumber: 'TFE-PO-2018-0071',
      incoterm: 'CIF',
      incotermPlace: 'Shanghai, China',
      incotermVersion: '2020',
    });
    expect((built.body.items as Record<string, unknown>[])[0]).toMatchObject({
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
  });

  it('AC4 a sales contract draft that states no delivery terms or origin starts them as Not set', async () => {
    const data = page('sales_contract');
    for (const name of ['incoterm', 'incotermPlace', 'incotermVersion', 'originCountry'])
      data.draft.fields[name] = { value: null, confidence: 0, evidence: null };
    renderPage(data);
    await screen.findByLabelText('Incoterms rule');
    expect(input('Incoterms rule').value).toBe('');
    expect(input('Named place (as printed)').value).toBe('');
    expect(input('Incoterms version').value).toBe('');
    expect(input('Country of origin').value).toBe('');
  });

  it('AC1: a certificate of analysis shows its lots as editable text and the quality stages', async () => {
    renderPage(page('certificate_of_analysis'));
    const lots = (await screen.findByLabelText(/Assays per lot/)) as HTMLTextAreaElement;
    expect(lots.value.split('\n')).toHaveLength(20);
    expect(lots.value).toContain('Lot 01: Ni 38.26%');
    expect(screen.getByRole('option', { name: 'FA · Final analysis' })).toBeTruthy();
  });

  it('AC2: a proposed link is shown and preselected', async () => {
    renderPage(page('final_invoice'));
    expect(await screen.findByText('Laimon links it to')).toBeTruthy();
    expect(input('Contract').value).toBe('con_1');
    expect(input('Delivery').value).toBe('del_1');
    expect(input('Provisional invoice it settles').value).toBe('inv_1');
  });

  it('AC2: when linking asks, the user picks from the open candidates, and the deliveries follow the contract', async () => {
    renderPage(page('proforma_invoice', { links: asking }));
    expect(await screen.findByText(asking.status === 'ask' ? asking.question : '')).toBeTruthy();
    const contractSelect = screen.getByLabelText('Contract');
    expect(input('Contract').value).toBe('');
    expect(
      within(contractSelect)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([
      'Choose…',
      'PC000001 · Glencore International AG · P118317',
      'PC000002 · Glencore International AG',
    ]);
    const deliveryLabels = () =>
      within(screen.getByLabelText('Delivery'))
        .getAllByRole('option')
        .map((o) => o.textContent);
    expect(deliveryLabels()).toHaveLength(3);
    fireEvent.change(contractSelect, { target: { value: 'con_2' } });
    expect(deliveryLabels()).toEqual(['Choose…', 'PC000002/01/1 · PC000002 · 2019-02-01']);
  });

  it('AC5: a draft without a PDF says it must be attached first and Confirm is disabled', async () => {
    renderPage(page('purchase_contract', { hasFile: false }));
    expect(await screen.findByText(/Attach the PDF first/)).toBeTruthy();
    expect(confirmButton().hasAttribute('disabled')).toBe(true);
  });

  it('AC5: with the PDF attached there is no such notice and Confirm is enabled', async () => {
    renderPage(page('purchase_contract'));
    await screen.findByRole('heading', { name: /^New purchase contract/ });
    expect(screen.queryByText(/Attach the PDF first/)).toBeNull();
    expect(confirmButton().hasAttribute('disabled')).toBe(false);
  });

  it('AC3: confirming posts the body the confirm API accepts and opens the created record', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: 'inv_9',
            objectType: 'invoice',
            created: [],
            redirectTo: '/process/purchasing/contracts/con_1',
          }),
          { status: 201 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    const router = renderPage(page('proforma_invoice'));
    await screen.findByLabelText('Invoice number');
    fireEvent.change(input('Invoice date'), { target: { value: '2018-12-20' } });
    fireEvent.change(screen.getAllByLabelText('Metal')[0]!, { target: { value: 'Ni' } });
    fireEvent.change(screen.getAllByLabelText('Assay %')[0]!, { target: { value: '100' } });
    fireEvent.change(screen.getAllByLabelText('Payable %')[0]!, { target: { value: '100' } });
    fireEvent.change(screen.getAllByLabelText('Price per mt')[0]!, {
      target: { value: '2185755.86' },
    });
    fireEvent.click(confirmButton());
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/process/purchasing/contracts/con_1')
    );
    expect(await screen.findByText('Contract overview')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/confirm');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({
      contractId: 'con_1',
      deliveryId: 'del_1',
      externalNumber: 'GLN-PI-2018-0412',
      invoiceDate: '2018-12-20',
      invoicedPct: '90',
      currency: 'USD',
      lines: [{ element: 'Ni', assayPct: '100', payablePct: '100', metalPrice: '2185755.86' }],
    });
  });

  it('AC4: validation errors from the server show next to their fields and the page stays', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: 'invalid',
            issues: {
              invoiceDate: 'Enter a valid date (YYYY-MM-DD)',
              'lines.0.assayPct': 'Enter a percentage between 0 and 100',
              deliveryId: 'Not a delivery of this contract',
            },
          }),
          { status: 400 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    const router = renderPage(page('proforma_invoice'));
    await screen.findByLabelText('Invoice number');
    fireEvent.click(confirmButton());
    const date = input('Invoice date');
    await waitFor(() => expect(date.getAttribute('aria-describedby')).toBeTruthy());
    const near = (el: HTMLElement) =>
      document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(near(date)).toBe('Enter a valid date (YYYY-MM-DD)');
    expect(near(screen.getAllByLabelText('Assay %')[0]!)).toBe(
      'Enter a percentage between 0 and 100'
    );
    expect(near(screen.getByLabelText('Delivery'))).toBe('Not a delivery of this contract');
    expect(router.state.location.pathname).toBe('/laimon/drafts/drf_1');
    // What the user typed is still there
    expect(input('Invoice number').value).toBe('GLN-PI-2018-0412');
  });

  it('AC4: a lot line that cannot be read stops in the browser, next to the lots, with nothing sent', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderPage(page('certificate_of_analysis'));
    const lots = (await screen.findByLabelText(/Assays per lot/)) as HTMLTextAreaElement;
    fireEvent.change(lots, { target: { value: 'Lot 01: Ni 38.26%\nnot a lot' } });
    fireEvent.click(confirmButton());
    expect(await screen.findByText(/Cannot read: not a lot/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AC4: an error the form has no field for is listed above it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'invalid', issues: { 'charges.0.code': 'Bad' } }), {
            status: 400,
          })
      )
    );
    renderPage(page('proforma_invoice'));
    await screen.findByLabelText('Invoice number');
    fireEvent.click(confirmButton());
    expect((await screen.findByRole('alert')).textContent).toContain('charges.0.code: Bad');
  });
});

describe('reading rules on the draft page', () => {
  it('AC8: a value shows its evidence and the rule that shaped it, and the other values show no rule', async () => {
    // The old screen (a contract draft shows this in its source panel instead: see laimon.draft.review.test)
    const base = page('proforma_invoice');
    renderPage({
      ...base,
      draft: {
        ...base.draft,
        fields: {
          ...base.draft.fields,
          ourReference: {
            value: 'P118317',
            confidence: 0.95,
            evidence: 'Buyer reference P118317',
            ruleId: 'rul_1',
          },
        },
      },
      fieldLabels: { ...base.fieldLabels, ourReference: 'Our contract number' },
      fieldRules: {
        ourReference: { id: 'rul_1', instruction: "Our contract number is the buyer's reference" },
      },
      rules: [],
    } as ReturnType<typeof page>);
    expect(await screen.findByText('“Buyer reference P118317”')).toBeTruthy();
    const shown = screen.getAllByText("Rule: Our contract number is the buyer's reference");
    expect(shown).toHaveLength(1);
    expect(shown[0]?.closest('.draft__field')?.textContent).toContain('Our contract number');
  });

  it('AC5: the page offers Teach me, Re-read with current rules and the rules in force', async () => {
    const base = page('proforma_invoice');
    renderPage({
      ...base,
      rules: [
        {
          id: 'rul_9',
          kind: 'proforma_invoice',
          partnerId: null,
          partnerName: null,
          instruction: 'Use the net total',
          example: null,
          active: true,
          authorId: 'u1',
          author: 'Ann',
          sourceDraftId: null,
          createdAt: '2026-12-09',
          updatedAt: '2026-12-09',
        },
      ],
      laimonAvailable: false,
    } as ReturnType<typeof page>);
    expect(await screen.findByRole('region', { name: 'Teach me' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-read with current rules' })).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Rules in force' })).getByText('Use the net total')
    ).toBeTruthy();
  });
});
