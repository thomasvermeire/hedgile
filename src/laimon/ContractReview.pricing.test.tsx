// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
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

// The Glencore specimen holds no event or fixed-month lines, so this fixture does: both provisional
// lines follow the holding title certificate, cobalt is priced on a fixed month
const PRICING = [
  'LME Nickel Cash Settlement | provisional | 70 | first_n_business_days | 10 | 0 | holding_title_certificate',
  'LME Nickel Cash Settlement | final | 70 | first_n_business_days | 10 | 1 |',
  'Metal Bulletin Low Grade Low (MBLL) | provisional | 46 | first_n_business_days | 4 | 0 | holding_title_certificate',
  'Metal Bulletin Low Grade Low (MBLL) | final | 46 | fixed_month | | | 2019-04',
].join('\n');

const NICKEL = 'Nickel · LME Nickel Cash Settlement';
const COBALT = 'Cobalt · Metal Bulletin Low Grade Low (MBLL)';

async function ready(pricing = PRICING) {
  const fields = specimenFields({
    pricingLines: { value: pricing, confidence: 0.9, evidence: 'Quotational period: ...', page: 3 },
    priceBasis: {
      value: 'Nickel: LME cash, average; Cobalt: MBLL, average',
      confidence: 0.9,
      evidence: 'Price basis clause',
    },
  });
  const router = renderReview(reviewPage(fields));
  await screen.findByRole('heading', { name: /^New purchase contract/ });
  openTab(/Pricing conditions/);
  return router;
}

const card = (name: string) => within(screen.getByRole('region', { name, hidden: true }));
const dataRows = (name: string) =>
  card(name)
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell', { hidden: true })
        .map((c) => c.textContent)
        .slice(0, 3)
    );

describe('Contract review: metal pricing conditions', () => {
  it('D AC1: a section "Metal pricing conditions" has one card per payable metal with its reference in the header', async () => {
    await ready();
    expect(
      screen.getByRole('heading', { name: 'Metal pricing conditions', hidden: true })
    ).toBeTruthy();
    for (const title of [NICKEL, COBALT]) {
      expect(screen.getByRole('heading', { name: title, hidden: true })).toBeTruthy();
    }
    expect(
      within(
        screen.getByRole('region', { name: 'Metal pricing conditions', hidden: true })
      ).getAllByRole('table', { hidden: true })
    ).toHaveLength(2);
    // no longer a field per row
    expect(within(panelOf('pricing-conditions')).queryByLabelText('Payable %')).toBeNull();
  });

  it('D AC2: the final and provisional lines are rows of one table, the period as a sentence', async () => {
    await ready();
    expect(dataRows(COBALT)).toEqual([
      ['Final', '46%', 'Average of April 2019 (fixed month)'],
      [
        'Provisional',
        '46%',
        'Average of the first 4 business days of the month of the holding title certificate (M+0)',
      ],
    ]);
    expect(dataRows(NICKEL)).toEqual([
      [
        'Final',
        '70%',
        'Average of the first 10 business days of the month after the delivery month (M+1)',
      ],
      [
        'Provisional',
        '70%',
        'Average of the first 10 business days of the month of the holding title certificate (M+0)',
      ],
    ]);
  });

  it('D AC3: a pencil opens only that line, with only the inputs of its rule and a Reads as sentence that follows the inputs', async () => {
    await ready();
    const cobalt = card(COBALT);
    fireEvent.click(cobalt.getByRole('button', { name: 'Edit Final Cobalt line', hidden: true }));
    expect(cobalt.getByLabelText('Month (YYYY-MM)')).toBeTruthy();
    expect(cobalt.queryByLabelText('Days (n)')).toBeNull();
    expect(cobalt.queryByLabelText('Months after (M+)')).toBeNull();
    // only that line is open
    expect(cobalt.getAllByLabelText('Payable %')).toHaveLength(1);
    expect(card(NICKEL).queryByLabelText('Payable %')).toBeNull();
    expect(
      cobalt.getByText('Average of April 2019 (fixed month)', { selector: 'strong' })
    ).toBeTruthy();

    fireEvent.change(cobalt.getByLabelText('Month (YYYY-MM)'), { target: { value: '2019-05' } });
    expect(
      cobalt.getByText('Average of May 2019 (fixed month)', { selector: 'strong' })
    ).toBeTruthy();
    fireEvent.change(cobalt.getByLabelText('Quotational period'), {
      target: { value: 'first_n_business_days' },
    });
    expect(cobalt.queryByLabelText('Month (YYYY-MM)')).toBeNull();
    fireEvent.change(cobalt.getByLabelText('Days (n)'), { target: { value: '5' } });
    fireEvent.change(cobalt.getByLabelText('Months after (M+)'), { target: { value: '1' } });
    expect(
      cobalt.getByText(
        'Average of the first 5 business days of the month after the delivery month (M+1)',
        { selector: 'strong' }
      )
    ).toBeTruthy();
    fireEvent.change(cobalt.getByLabelText('Quotational period'), {
      target: { value: 'month_average' },
    });
    expect(cobalt.queryByLabelText('Days (n)')).toBeNull();
    fireEvent.change(cobalt.getByLabelText('Month follows event'), {
      target: { value: 'holding_title_certificate' },
    });
    expect(
      cobalt.getByText('Average of the month after the holding title certificate (M+1)', {
        selector: 'strong',
      })
    ).toBeTruthy();
  });

  it('D AC3: Save keeps the line, clears the inputs the rule does not use and posts the new terms', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    const cobalt = card(COBALT);
    fireEvent.click(cobalt.getByRole('button', { name: 'Edit Final Cobalt line', hidden: true }));
    fireEvent.change(cobalt.getByLabelText('Quotational period'), {
      target: { value: 'first_n_business_days' },
    });
    fireEvent.change(cobalt.getByLabelText('Days (n)'), { target: { value: '5' } });
    fireEvent.change(cobalt.getByLabelText('Months after (M+)'), { target: { value: '1' } });
    fireEvent.click(cobalt.getByRole('button', { name: 'Save', hidden: true }));
    expect(dataRows(COBALT)[0]).toEqual([
      'Final',
      '46%',
      'Average of the first 5 business days of the month after the delivery month (M+1)',
    ]);
    await confirmAndWait(router);
    const items = confirmedBody(fetchMock).items as {
      pricing: Record<string, unknown>[];
    }[];
    const pricing = items[0]!.pricing;
    expect(pricing).toHaveLength(4);
    // the posted order is the order of the lines in the draft; the fixed month is gone
    expect(pricing[3]).toEqual({
      metalReferenceId: 'ref_co',
      kind: 'final',
      payablePct: '46',
      qpRule: 'first_n_business_days',
      qpN: 5,
      qpOffset: 1,
    });
    expect(pricing[2]).toMatchObject({
      kind: 'provisional',
      qpOffset: 0,
      qpEvent: 'holding_title_certificate',
    });
  });

  it('D AC4: a final line cannot be removed, a provisional can, and "+ Add provisional line" shows only when there is none', async () => {
    await ready();
    const cobalt = card(COBALT);
    expect(
      cobalt.queryByRole('button', { name: 'Remove Final Cobalt line', hidden: true })
    ).toBeNull();
    expect(
      cobalt.getByRole('button', { name: 'Remove Provisional Cobalt line', hidden: true })
    ).toBeTruthy();
    expect(
      cobalt.queryByRole('button', { name: '+ Add provisional line', hidden: true })
    ).toBeNull();

    fireEvent.click(
      cobalt.getByRole('button', { name: 'Remove Provisional Cobalt line', hidden: true })
    );
    expect(dataRows(COBALT)).toHaveLength(1);
    // Nickel keeps its own
    expect(
      card(NICKEL).queryByRole('button', { name: '+ Add provisional line', hidden: true })
    ).toBeNull();
    fireEvent.click(cobalt.getByRole('button', { name: '+ Add provisional line', hidden: true }));
    // it opens at once, with the final line's payable %, and Cancel takes it away
    expect((cobalt.getByLabelText('Payable %') as HTMLInputElement).value).toBe('46');
    fireEvent.click(cobalt.getByRole('button', { name: 'Cancel', hidden: true }));
    expect(dataRows(COBALT)).toHaveLength(1);
    expect(
      cobalt.getByRole('button', { name: '+ Add provisional line', hidden: true })
    ).toBeTruthy();
  });

  it('D AC4: removing a final line is only possible by removing the metal; one without a final line is flagged', async () => {
    await ready('LME Nickel Cash Settlement | provisional | 70 | first_n_business_days | 10 | 0 |');
    expect(screen.getByRole('alert').textContent).toMatch(
      /Each metal needs a final pricing line.*Nickel/
    );
    expect(
      card(NICKEL).getByRole('button', { name: '+ Add final line', hidden: true })
    ).toBeTruthy();
    fireEvent.click(card(NICKEL).getByRole('button', { name: '+ Add final line', hidden: true }));
    expect(card(NICKEL).getByLabelText('Payable %')).toBeTruthy();
  });

  it('D AC4: "+ Add metal" adds a card with its reference open, and a reference that matched nothing opens too', async () => {
    await ready('Unknown Exchange Metal | final | 70 | first_n_business_days | 10 | 1 |');
    const unmatched = within(
      screen.getByRole('region', { name: 'Choose a reference', hidden: true })
    );
    expect(unmatched.getByText(/Unknown Exchange Metal/)).toBeTruthy();
    expect(unmatched.getByLabelText('Metal reference')).toBeTruthy();
    fireEvent.change(unmatched.getByLabelText('Metal reference'), { target: { value: 'ref_ni' } });
    fireEvent.click(unmatched.getByRole('button', { name: 'Save', hidden: true }));
    expect(screen.getByRole('heading', { name: NICKEL, hidden: true })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ Add metal', hidden: true }));
    const added = screen.getAllByRole('region', { name: 'Choose a reference', hidden: true });
    expect(added).toHaveLength(1);
  });

  it('D AC5: nothing edited posts the same pricing lines as the draft holds', async () => {
    const fetchMock = stubConfirm();
    const router = await ready();
    await confirmAndWait(router);
    const items = confirmedBody(fetchMock).items as { pricing: Record<string, unknown>[] }[];
    expect(items[0]!.pricing).toEqual([
      {
        metalReferenceId: 'ref_ni',
        kind: 'provisional',
        payablePct: '70',
        qpRule: 'first_n_business_days',
        qpN: 10,
        qpOffset: 0,
        qpEvent: 'holding_title_certificate',
      },
      {
        metalReferenceId: 'ref_ni',
        kind: 'final',
        payablePct: '70',
        qpRule: 'first_n_business_days',
        qpN: 10,
        qpOffset: 1,
      },
      {
        metalReferenceId: 'ref_co',
        kind: 'provisional',
        payablePct: '46',
        qpRule: 'first_n_business_days',
        qpN: 4,
        qpOffset: 0,
        qpEvent: 'holding_title_certificate',
      },
      {
        metalReferenceId: 'ref_co',
        kind: 'final',
        payablePct: '46',
        qpRule: 'fixed_month',
        qpMonth: '2019-04',
      },
    ]);
  });

  it('D AC5: a server error on a pricing line opens that line on the Pricing conditions tab', async () => {
    stubConfirm({
      status: 400,
      body: { error: 'invalid', issues: { 'items.0.pricing.3.qpMonth': 'Enter a month' } },
    });
    await ready();
    openTab(/Item and quality/);
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Enter a month')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: /Pricing conditions/ }).getAttribute('aria-selected')
    ).toBe('true');
    expect(card(COBALT).getByLabelText('Month (YYYY-MM)')).toBeTruthy();
    // the other lines stay closed
    expect(card(NICKEL).queryByLabelText('Payable %')).toBeNull();
  });

  it('D AC1: each metal card has a source pill; the printed price basis shows only in the Source panel', async () => {
    await ready();
    expect(screen.queryByText(/Nickel: LME cash, average/)).toBeNull();
    expect(pill('Cobalt pricing').textContent).toContain('Laimon · 90%');
    fireEvent.click(pill('Cobalt pricing'));
    expect(within(sourcePanel()).getByText(/Nickel: LME cash, average/)).toBeTruthy();
    // one pill per card
    expect(card(COBALT).getAllByRole('button', { name: /^Source of /, hidden: true })).toHaveLength(
      1
    );
  });
});
