// Helpers of the contract review tests (jsdom): the draft page rendered with a loader, the fetch
// double, and the lookups the tests share.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, vi } from 'vitest';
import LaimonDraft, { action } from '../routes/laimon.draft';
import { emptyOptions, type ConfirmOptions } from './ConfirmDocumentFields';
import { extractionKinds, type DraftFields } from './kinds';
import { fixtureResponse } from './specimens';

export const reviewOptions = {
  ...emptyOptions,
  vendors: [{ id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' }],
  vendorMatch: {
    status: 'matched' as const,
    partner: { id: 'bp_glencore', number: 'V000001', name: 'Glencore International AG' },
  },
  materials: [
    {
      id: 'mat_m0001',
      code: 'M-0001',
      name: 'Intermediate Product of Nickel Metallurgy',
      metal: 'Nickel',
      typicalAnalysis: [
        { element: 'Ni', percentage: '35.0', basis: 'NDW' },
        { element: 'H2O', percentage: '46', basis: 'NWW' },
      ],
    },
  ],
  references: [
    { id: 'ref_ni', metal: 'Nickel', name: 'LME Nickel Cash Settlement' },
    { id: 'ref_co', metal: 'Cobalt', name: 'Metal Bulletin Low Grade Low (MBLL)' },
  ],
} as unknown as ConfirmOptions;

export const QUANTITY_QUOTE = 'approximately 355 mt contained nickel';

/** The Glencore specimen with a flagged quantity and no material, as the screen is usually met. */
export function specimenFields(over: DraftFields = {}): DraftFields {
  return {
    ...fixtureResponse('purchase_contract'),
    ourReference: {
      value: 'P118317',
      confidence: 0.97,
      evidence: 'YOUR REFERENCE NO P118317',
      page: 2,
    },
    quantity: { value: '355 mt', confidence: 0.72, evidence: QUANTITY_QUOTE, page: 4 },
    material: { value: null, confidence: 0, evidence: null },
    ...over,
  };
}

export function reviewPage(fields: DraftFields = specimenFields(), hasFile = true) {
  const info = extractionKinds.purchase_contract!;
  return {
    draft: {
      id: 'drf_1',
      kind: 'purchase_contract',
      status: 'draft',
      filename: 'contract.pdf',
      fields,
      hasFile,
    },
    kindLabel: info.label,
    fieldLabels: info.fields,
    readings: [],
    comparison: null,
    links: null,
    options: reviewOptions,
  };
}

export function renderReview(data: ReturnType<typeof reviewPage>) {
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

/** fetch double: the confirm call answers with `answer`; anything else is ok. */
export function stubConfirm(answer?: { status: number; body: unknown }) {
  const fetchMock = vi.fn(async (url: string) =>
    String(url).endsWith('/confirm')
      ? new Response(
          JSON.stringify(
            answer?.body ?? { id: 'con_1', redirectTo: '/process/purchasing/contracts/con_1' }
          ),
          { status: answer?.status ?? 201 }
        )
      : new Response(JSON.stringify({ ok: true }), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const pill = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^Source of ${label}:`), hidden: true });
export const sourcePanel = () => screen.getByRole('complementary', { name: 'Source' });
export const confirmButton = () =>
  screen.getByRole('button', { name: 'Confirm and save contract' });
export const panelOf = (id: string) => document.getElementById(`panel-${id}`) as HTMLElement;

export function openTab(name: RegExp) {
  fireEvent.click(screen.getByRole('tab', { name }));
}

/** The JSON the confirm call was sent. */
export function confirmedBody(fetchMock: ReturnType<typeof stubConfirm>): Record<string, unknown> {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/confirm')) as
    [string, RequestInit] | undefined;
  if (!call) throw new Error('confirm was not called');
  return JSON.parse(call[1].body as string) as Record<string, unknown>;
}

export async function confirmAndWait(router: ReturnType<typeof renderReview>) {
  fireEvent.click(confirmButton());
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/process/purchasing/contracts/con_1')
  );
}
