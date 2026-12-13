// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  QUANTITY_QUOTE,
  confirmAndWait,
  confirmButton,
  confirmedBody,
  openTab,
  panelOf,
  pill,
  renderReview,
  reviewPage,
  sourcePanel,
  specimenFields,
  stubConfirm,
} from './review-test-support';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A draft whose item values were all read with confidence: nothing opens by itself. */
function sureFields() {
  return specimenFields({
    material: {
      value: 'Intermediate Product of Nickel Metallurgy',
      confidence: 0.96,
      evidence: 'Intermediate Product of Nickel Metallurgy',
      page: 1,
    },
    quantity: { value: '355 mt', confidence: 0.95, evidence: QUANTITY_QUOTE, page: 4 },
    toleranceOption: { value: 'seller', confidence: 0.9, evidence: 'at the seller’s option' },
    contractualAnalysis: {
      value: 'Ni | 30 | 40\nS | | 6\nH2O | | 50',
      confidence: 0.95,
      evidence: 'Ni 30-40%, S max 6%, moisture max 50%',
      page: 3,
    },
  });
}

async function ready(fields = sureFields()) {
  const router = renderReview(reviewPage(fields));
  await screen.findByRole('heading', { name: /^New purchase contract/ });
  openTab(/Item and quality/);
  return router;
}

const item = () => panelOf('item');
const hiddenValue = (name: string) =>
  (item().querySelector(`input[type="hidden"][name="${name}"]`) as HTMLInputElement | null)?.value;

describe('Contract review: the Item and quality tab', () => {
  it('C AC1: every line is read-only with a pencil that opens just that line, and Cancel restores the value', async () => {
    await ready();
    const card = within(screen.getByRole('region', { name: 'Item', hidden: true }));
    expect(card.queryByLabelText('Tolerance %')).toBeNull();
    expect(card.getByText("± 20% · seller's option")).toBeTruthy();
    // the value is still posted, from a hidden input
    expect(hiddenValue('tolerancePct')).toBe('20');
    expect(hiddenValue('toleranceOption')).toBe('seller');

    fireEvent.click(card.getByRole('button', { name: 'Edit Tolerance' }));
    const percent = card.getByLabelText('Tolerance %') as HTMLInputElement;
    expect(percent.value).toBe('20');
    // only that line opened
    expect(card.queryByLabelText('Quantity')).toBeNull();
    expect(card.queryByLabelText('Material')).toBeNull();
    expect(card.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(card.getByRole('button', { name: 'Save' })).toBeTruthy();

    fireEvent.change(percent, { target: { value: '5' } });
    fireEvent.click(card.getByRole('button', { name: 'Cancel' }));
    expect(card.getByText("± 20% · seller's option")).toBeTruthy();
    expect(hiddenValue('tolerancePct')).toBe('20');
  });

  it('C AC1: Save keeps the typed value as the line and posts it; the quality and container lines have a pencil too', async () => {
    const router = await ready();
    const fetchMock = stubConfirm();
    const card = within(screen.getByRole('region', { name: 'Item', hidden: true }));
    fireEvent.click(card.getByRole('button', { name: 'Edit Tolerance' }));
    fireEvent.change(card.getByLabelText('Tolerance %'), { target: { value: '5' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    expect(card.getByText("± 5% · seller's option")).toBeTruthy();
    expect(card.queryByLabelText('Tolerance %')).toBeNull();
    expect(within(item()).getByRole('button', { name: 'Edit Ni' })).toBeTruthy();
    await confirmAndWait(router);
    const items = confirmedBody(fetchMock).items as { tolerancePct: string }[];
    expect(items[0]?.tolerancePct).toBe('5');
  });

  it('C AC2: an empty, flagged or new line opens by itself, a sure one does not', async () => {
    // material not in the PDF, quantity read with low confidence
    await ready(specimenFields());
    const card = within(screen.getByRole('region', { name: 'Item', hidden: true }));
    expect(card.getByLabelText('Material')).toBeTruthy();
    expect(card.getByLabelText('Quantity')).toBeTruthy();
    expect(card.queryByLabelText('Tolerance %')).toBeNull();
    expect(card.getByText('± 20%')).toBeTruthy();
    // a new element opens at once and Cancel takes it away
    fireEvent.click(within(item()).getByRole('button', { name: '+ Add element' }));
    expect(within(item()).getByLabelText('Element')).toBeTruthy();
    fireEvent.click(within(item()).getAllByRole('button', { name: 'Cancel' }).at(-1)!);
    expect(within(item()).queryByLabelText('Element')).toBeNull();
  });

  it('C AC2: a line with a server error opens without a click', async () => {
    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { 'items.0.tolerancePct': 'Enter a percentage' } },
    });
    await ready();
    expect(screen.queryByText('Enter a percentage')).toBeNull();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter a percentage')).toBeTruthy();
    expect(within(item()).getByLabelText('Tolerance %')).toBeTruthy();
  });

  it('C AC3: the Item card words material, quantity and tolerance, and the analysis is one table with dashes and a remove per row', async () => {
    await ready();
    const card = within(screen.getByRole('region', { name: 'Item', hidden: true }));
    expect(card.getByText('Material')).toBeTruthy();
    expect(card.getByText('M-0001 · Intermediate Product of Nickel Metallurgy')).toBeTruthy();
    expect(card.getByText('355 mt contained Ni')).toBeTruthy();
    expect(card.getByText("± 20% · seller's option")).toBeTruthy();

    const quality = within(
      screen.getByRole('region', { name: 'Quality · contractual analysis', hidden: true })
    );
    const tables = quality.getAllByRole('table', { hidden: true });
    expect(tables).toHaveLength(1);
    const rows = within(tables[0]!).getAllByRole('row', { hidden: true });
    expect(rows).toHaveLength(4); // one header row and three lines
    expect(
      within(rows[0]!)
        .getAllByRole('columnheader', { hidden: true })
        .map((h) => h.textContent)
    ).toEqual(['Element', 'Typical %', 'Min %', 'Max %', 'Value %', '']);
    const sulphur = within(rows[2]!).getAllByRole('cell', { hidden: true });
    expect(sulphur.map((c) => c.textContent).slice(0, 4)).toEqual(['S', '—', '—', '6']);
    const nickel = within(rows[1]!).getAllByRole('cell', { hidden: true });
    expect(nickel.map((c) => c.textContent).slice(0, 4)).toEqual(['Ni', '35.0', '30', '40']);
    expect(quality.getByRole('button', { name: 'Remove Ni', hidden: true })).toBeTruthy();
    expect(quality.getByRole('button', { name: 'Remove S', hidden: true })).toBeTruthy();
    // moisture is already a line: it is not offered again
    expect(
      quality.queryByRole('button', { name: '+ Add moisture (H2O)', hidden: true })
    ).toBeNull();
    // the rows keep their field names
    expect(hiddenValue('analysis.1.element')).toBe('S');
    expect(hiddenValue('analysis.1.max')).toBe('6');
    fireEvent.click(quality.getByRole('button', { name: 'Remove S', hidden: true }));
    expect(hiddenValue('analysis.1.element')).toBe('H2O');
  });

  it('C AC4: the container limits card has an empty state and adds a row that is posted as containerLimits', async () => {
    const router = await ready();
    const fetchMock = stubConfirm();
    const card = within(
      screen.getByRole('region', { name: 'Delivery maximum per container type', hidden: true })
    );
    expect(card.getByText('No container limits.')).toBeTruthy();
    fireEvent.click(card.getByRole('button', { name: '+ Add container type' }));
    fireEvent.change(card.getByLabelText('Container type'), { target: { value: '20ft' } });
    fireEvent.change(card.getByLabelText('Max WMT'), { target: { value: '25' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    expect(card.getByText('20ft')).toBeTruthy();
    expect(card.queryByText('No container limits.')).toBeNull();
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock).containerLimits).toEqual([
      { containerType: '20ft', maxWmt: '25' },
    ]);
  });

  it('C AC4: without a container row the confirm body has no containerLimits, and an error on one opens its tab and row', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    await confirmAndWait(router);
    expect('containerLimits' in confirmedBody(fetchMock)).toBe(false);
    cleanup();

    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { 'containerLimits.0.maxWmt': 'Enter a number above 0' } },
    });
    await ready();
    const card = within(
      screen.getByRole('region', { name: 'Delivery maximum per container type', hidden: true })
    );
    fireEvent.click(card.getByRole('button', { name: '+ Add container type' }));
    fireEvent.change(card.getByLabelText('Container type'), { target: { value: '20ft' } });
    fireEvent.change(card.getByLabelText('Max WMT'), { target: { value: '0' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    openTab(/Pricing conditions/);
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter a number above 0')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: /Item and quality/ }).getAttribute('aria-selected')
    ).toBe('true');
    expect(card.getByLabelText('Max WMT')).toBeTruthy();
  });

  it('C AC5: each card has one source pill with the average confidence, and no field has a pill of its own on this tab', async () => {
    await ready(specimenFields());
    // quantity 72%, basis, element and tolerance 95%: (72 + 3 x 95) / 4 = 89%
    expect(pill('Item').textContent).toBe('!Check · 89%');
    expect(pill('Contractual analysis').textContent).toBe('–Not in PDF');
    const pills = within(item()).getAllByRole('button', { name: /^Source of /, hidden: true });
    expect(pills).toHaveLength(2);
    expect(
      within(item()).queryByRole('button', {
        name: /^Source of (Quantity|Material|Tolerance)/,
        hidden: true,
      })
    ).toBeNull();
  });

  it('C AC6: the printed clause is not on the page, and clicking the pill shows it in the Source panel', async () => {
    await ready(specimenFields());
    expect(screen.queryByText(QUANTITY_QUOTE)).toBeNull();
    fireEvent.click(pill('Item'));
    expect(within(sourcePanel()).getByText(QUANTITY_QUOTE).tagName).toBe('MARK');
    // clicking again closes it
    fireEvent.click(pill('Item'));
    expect(screen.queryByText(QUANTITY_QUOTE)).toBeNull();
  });

  it('C AC7: opening another tab collapses the Source panel', async () => {
    await ready(specimenFields());
    fireEvent.click(pill('Item'));
    fireEvent.click(screen.getByRole('button', { name: 'Show all sources' }));
    expect(
      within(sourcePanel()).getByRole('list', { name: 'Everything Laimon read' })
    ).toBeTruthy();
    openTab(/Pricing conditions/);
    expect(sourcePanel().textContent).toContain('Select a source chip');
    expect(screen.queryByRole('list', { name: 'Everything Laimon read' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Show all sources' }).getAttribute('aria-expanded')
    ).toBe('false');
    expect(pill('Item').getAttribute('aria-pressed')).toBe('false');
  });

  it('C AC8: the Teach me box is the first thing in the side column, above the Source panel, and only once', async () => {
    await ready(specimenFields());
    expect(screen.getAllByRole('region', { name: 'Teach me' })).toHaveLength(1);
    const side = sourcePanel().parentElement as HTMLElement;
    expect(side.className).toContain('rv-side');
    expect(side.firstElementChild?.getAttribute('aria-label')).toBe('Teach me');
    expect(side.children[1]).toBe(sourcePanel());
    // its labels sit above the controls
    expect(within(side).getByLabelText('About').tagName).toBe('SELECT');
  });

  it('C AC9: confirming posts the same body as before when nothing was edited', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    await confirmAndWait(router);
    const body = confirmedBody(fetchMock);
    expect(body).toMatchObject({
      partnerId: 'bp_glencore',
      items: [
        {
          materialId: 'mat_m0001',
          quantity: '355',
          unit: 'mt',
          quantityBasis: 'contained_metal',
          quantityBasisElement: 'Ni',
          tolerancePct: '20',
          toleranceOption: 'seller',
        },
      ],
    });
    expect(body.analysis).toEqual([
      { element: 'Ni', min: '30', max: '40', value: '' },
      { element: 'S', min: '', max: '6', value: '' },
      { element: 'H2O', min: '', max: '50', value: '' },
    ]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
