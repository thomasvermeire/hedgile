// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { today } from '../posting/dates';
import { formatDate } from '../ui/format';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import {
  confirmAndWait,
  confirmButton,
  confirmedBody,
  openTab,
  panelOf,
  pill,
  renderReview,
  reviewOptions,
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

const field = (value: string, confidence = 0.95, page = 2) => ({
  value,
  confidence,
  evidence: `printed: ${value}`,
  page,
});

function headerFields() {
  return specimenFields({
    theirReference: field('54917731'),
    expectedShipmentMonth: field('2019-01'),
    paymentDaysProvisional: field('5'),
    paymentDaysFinal: field('5'),
    paymentTerms: field('Payment within 5 days of the invoice date'),
  });
}

async function ready(fields = headerFields(), options: ConfirmOptions = reviewOptions) {
  const data = reviewPage(fields);
  data.options = options;
  const router = renderReview(data);
  await screen.findByRole('heading', { name: /^New purchase contract/ });
  return router;
}

const card = (name: string) => within(screen.getByRole('region', { name, hidden: true }));
/** The text of the value of a line of a card, by its label. */
const lineValue = (cardName: string, label: string) => {
  const line = card(cardName).getByText(label, { selector: '.rv-line__label' }).closest('.rv-line');
  return line?.querySelector('.rv-line__value')?.textContent;
};
const posted = (name: string) =>
  (panelOf('details').querySelector(`input[name="${name}"]`) as HTMLInputElement | null)?.value;

describe('Contract review: Header tab', () => {
  it('F AC1: the first tab is called Header and has the cards Parties and references, Dates and Commercial terms', async () => {
    await ready();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Header',
      'Item and quality',
      'Pricing conditions',
    ]);
    expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
    for (const title of ['Parties and references', 'Dates', 'Commercial terms']) {
      expect(
        within(panelOf('details')).getByRole('region', { name: title, hidden: true })
      ).toBeTruthy();
    }
  });

  it('F AC1: Parties and references reads the vendor and the numbers as read-only lines', async () => {
    await ready();
    const parties = 'Parties and references';
    expect(lineValue(parties, 'Vendor')).toBe('Glencore International AG · V000001');
    expect(lineValue(parties, 'Our contract number')).toBe('P118317 · YOUR REFERENCE NO');
    expect(lineValue(parties, 'Their contract number')).toBe('54917731 · SALES CONTRACT NO');
    expect(lineValue(parties, 'Their document reference')).toBe(
      'Not set · only if their invoices carry another number'
    );
    // read-only: no text box until the pencil is used
    expect(within(panelOf('details')).queryAllByRole('textbox', { hidden: true })).toHaveLength(0);
    // what is posted is what the form always posted
    expect(posted('partnerId')).toBe('bp_glencore');
    expect(posted('ourReference')).toBe('P118317');
    expect(posted('externalNumber')).toBe('54917731');
    expect(posted('counterpartyReference')).toBe('');
  });

  it('F AC2: Dates has the period, delivery, shipment and posting date, shown as 18 Nov 2018', async () => {
    await ready();
    expect(lineValue('Dates', 'Period')).toBe('18 Nov 2018 → 30 Apr 2019');
    expect(lineValue('Dates', 'Delivery')).toBe('15 Dec 2018 · expected December 2018');
    expect(lineValue('Dates', 'Shipment')).toBe('Expected January 2019');
    expect(lineValue('Dates', 'Posting date')).toBe(formatDate(today()));
    // ISO goes to the form
    expect(posted('startDate')).toBe('2018-11-18');
    expect(posted('endDate')).toBe('2019-04-30');
    expect(posted('deliveryDate')).toBe('2018-12-15');
    expect(posted('expectedDeliveryMonth')).toBe('2018-12');
    expect(posted('expectedShipmentMonth')).toBe('2019-01');
    expect(posted('postingDate')).toBe(today());
  });

  it('F AC3: Commercial terms has currency, provisional invoice and payment; the printed payment terms are only in the Source panel', async () => {
    await ready();
    const terms = 'Commercial terms';
    expect(lineValue(terms, 'Currency')).toBe('USD');
    expect(lineValue(terms, 'Provisional invoice')).toBe('90% of the commercial invoice');
    expect(lineValue(terms, 'Payment')).toBe(
      '5 days after the provisional invoice · 5 days after the final invoice'
    );
    expect(screen.queryByText(/Payment within 5 days of the invoice date/)).toBeNull();
    fireEvent.click(pill('Commercial terms'));
    expect(
      within(sourcePanel()).getByText(/Payment within 5 days of the invoice date/)
    ).toBeTruthy();
  });

  it('F AC3: a payment line with only one of the two terms shows just that one', async () => {
    await ready(
      headerFields_({ paymentDaysFinal: { value: null, confidence: 0, evidence: null } })
    );
    expect(lineValue('Commercial terms', 'Payment')).toBe('5 days after the provisional invoice');
  });

  it('F AC4: each card has one source pill, and the printed clause is not on the page', async () => {
    await ready();
    for (const title of ['Parties and references', 'Dates', 'Commercial terms']) {
      expect(card(title).getAllByRole('button', { name: /^Source of/, hidden: true })).toHaveLength(
        1
      );
    }
    expect(pill('Dates').textContent).toMatch(/^✓Laimon · \d+%$/);
    fireEvent.click(pill('Dates'));
    expect(pill('Dates').getAttribute('aria-pressed')).toBe('true');
    expect(within(sourcePanel()).getAllByText(/^Laimon read:/).length).toBeGreaterThan(1);
  });

  it('F AC4: the Period line edits both dates together in one row; Save posts ISO dates, Cancel changes nothing', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    fireEvent.click(card('Dates').getByRole('button', { name: 'Edit Period', hidden: true }));
    const start = card('Dates').getByLabelText('Start date') as HTMLInputElement;
    const end = card('Dates').getByLabelText('End date') as HTMLInputElement;
    expect([start.value, end.value]).toEqual(['18 Nov 2018', '30 Apr 2019']);
    // the other lines stay closed
    expect(card('Dates').queryByLabelText('Delivery date')).toBeNull();
    fireEvent.click(card('Dates').getByRole('button', { name: 'Cancel' }));
    expect(lineValue('Dates', 'Period')).toBe('18 Nov 2018 → 30 Apr 2019');

    fireEvent.click(card('Dates').getByRole('button', { name: 'Edit Period', hidden: true }));
    fireEvent.change(card('Dates').getByLabelText('Start date'), {
      target: { value: '01 Dec 2018' },
    });
    fireEvent.change(card('Dates').getByLabelText('End date'), {
      target: { value: '31 May 2019' },
    });
    fireEvent.click(card('Dates').getByRole('button', { name: 'Save' }));
    expect(lineValue('Dates', 'Period')).toBe('01 Dec 2018 → 31 May 2019');
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock)).toMatchObject({
      startDate: '2018-12-01',
      endDate: '2019-05-31',
    });
  });

  it('F AC4: the Delivery and Payment lines edit their fields together too', async () => {
    const router = await ready();
    void router;
    fireEvent.click(card('Dates').getByRole('button', { name: 'Edit Delivery', hidden: true }));
    expect(card('Dates').getByLabelText('Delivery date')).toBeTruthy();
    expect(card('Dates').getByLabelText('Expected delivery month (YYYY-MM)')).toBeTruthy();
    fireEvent.click(card('Dates').getByRole('button', { name: 'Cancel' }));
    fireEvent.click(
      card('Commercial terms').getByRole('button', { name: 'Edit Payment', hidden: true })
    );
    fireEvent.change(card('Commercial terms').getByLabelText('Payment days, final invoice'), {
      target: { value: '10' },
    });
    fireEvent.click(card('Commercial terms').getByRole('button', { name: 'Save' }));
    expect(lineValue('Commercial terms', 'Payment')).toBe(
      '5 days after the provisional invoice · 10 days after the final invoice'
    );
    expect(posted('paymentDaysFinal')).toBe('10');
  });

  it('F AC5: a vendor that matches no master data opens by itself, with the way out', async () => {
    await ready(headerFields(), {
      ...reviewOptions,
      vendorMatch: { status: 'proposed' as never } as never,
    });
    const parties = card('Parties and references');
    expect(parties.getByLabelText('Vendor')).toBeTruthy();
    expect(parties.getByText(/is not a vendor yet/)).toBeTruthy();
    // the other lines are closed
    expect(parties.queryByLabelText('Our contract number')).toBeNull();
    expect(pill('Parties and references').textContent).toContain('Check');
  });

  it('F AC5: an empty required line opens by itself and an empty optional one does not', async () => {
    await ready(
      headerFields_({
        endDate: { value: null, confidence: 0, evidence: null },
        deliveryPeriod: { value: null, confidence: 0, evidence: null },
        pricingPeriod: { value: null, confidence: 0, evidence: null },
      })
    );
    expect(card('Dates').getByLabelText('End date')).toBeTruthy();
    // the optional shipment line stays closed with a plain read-only value
    expect(card('Dates').queryByLabelText('Expected shipment month (YYYY-MM)')).toBeNull();
  });

  it('F AC5: a server error on a header field opens the Header tab on that line', async () => {
    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { startDate: 'Enter a date' } },
    });
    await ready();
    openTab(/Pricing conditions/);
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter a date')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Header/ }).getAttribute('aria-selected')).toBe('true');
    expect(card('Dates').getByLabelText('Start date')).toBeTruthy();
    // the other lines stay closed
    expect(card('Dates').queryByLabelText('Delivery date')).toBeNull();
  });

  it('F AC5: confirming without any edit posts the same header fields as before', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    await confirmAndWait(router);
    expect(confirmedBody(fetchMock)).toMatchObject({
      partnerId: 'bp_glencore',
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      expectedDeliveryMonth: '2018-12',
      expectedShipmentMonth: '2019-01',
      currency: 'USD',
      provisionalPct: '90',
      paymentDaysProvisional: '5',
      paymentDaysFinal: '5',
      postingDate: today(),
    });
  });
});

/** The header fields with some replaced. */
function headerFields_(over: Parameters<typeof specimenFields>[0]) {
  return { ...headerFields(), ...over };
}
