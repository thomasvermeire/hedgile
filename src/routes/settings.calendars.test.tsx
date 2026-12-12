// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReferenceCalendar } from '../calendars/types';
import Calendars, { loader } from './settings.calendars';

const lme: ReferenceCalendar = {
  referenceId: 'ref_lme_ni_cash',
  referenceName: 'LME Nickel Cash Settlement',
  metal: 'Nickel',
  weekdays: [1, 2, 3, 4, 5],
  holidays: ['2018-12-25', '2018-12-26', '2019-01-01'],
  holidayList: [
    { date: '2018-12-25', name: 'Christmas Day' },
    { date: '2018-12-26', name: 'Boxing Day' },
    { date: '2019-01-01', name: "New Year's Day" },
  ],
};
const mbll: ReferenceCalendar = {
  referenceId: 'ref_mb_co_mbll',
  referenceName: 'Metal Bulletin Low Grade Low (MBLL)',
  metal: 'Cobalt',
  weekdays: [3, 5],
  holidays: ['2018-12-26', '2019-04-19'],
  holidayList: [
    { date: '2018-12-26', name: 'Boxing Day' },
    { date: '2019-04-19', name: 'Good Friday' },
  ],
};

// The API answers with the active references only (listCalendars); the page lists what it gets.
vi.mock('../web/api', () => ({
  api: {
    get: vi.fn(async (path: string) =>
      path === '/calendars' ? { calendars: [lme, mbll], isAdmin: true } : { changes: [] }
    ),
  },
}));

const scrollIntoView = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00'));
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function openPage(at = '/settings/calendars') {
  const router = createMemoryRouter(
    [{ path: '/settings/calendars', loader, Component: Calendars }],
    { initialEntries: [at] }
  );
  render(<RouterProvider router={router} />);
  const strip = await screen.findByRole('region', { name: 'Count publication days' });
  return strip;
}

const source = (strip: HTMLElement) =>
  within(strip).getByRole('combobox', { name: 'Price source' });
const fromBox = (strip: HTMLElement) => within(strip).getByLabelText('From') as HTMLInputElement;
const toBox = (strip: HTMLElement) => within(strip).getByLabelText('To') as HTMLInputElement;
const result = (strip: HTMLElement) => within(strip).getByRole('status');

async function typeDate(box: HTMLInputElement, text: string) {
  await userEvent.clear(box);
  await userEvent.type(box, text);
}

describe('Count publication days strip', () => {
  it('AC1 one compact card at the top with Price source, From, To and the result on one row; the old counter is gone', async () => {
    const strip = await openPage();
    const regions = screen.getAllByRole('region');
    // The strip comes before the first source card.
    expect(regions[0]).toBe(strip);
    expect(
      strip.compareDocumentPosition(screen.getByRole('region', { name: lme.referenceName }))
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const row = strip.querySelector('.count-strip__row');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByLabelText('Price source')).toBeTruthy();
    expect(within(row as HTMLElement).getByLabelText('From')).toBeTruthy();
    expect(within(row as HTMLElement).getByLabelText('To')).toBeTruthy();
    expect(within(row as HTMLElement).getByRole('status')).toBeTruthy();
    // No submit button in the strip, and the old full-width checker is gone.
    expect(within(strip).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Publishing days checker' })).toBeNull();
    expect(screen.queryByText('Publishing days between two dates')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Count days' })).toBeNull();
  });

  it('AC2 Price source lists every active reference and counts with the chosen one calendar', async () => {
    const strip = await openPage();
    expect(
      within(source(strip))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([lme.referenceName, mbll.referenceName]);
    await typeDate(fromBox(strip), '24 Dec 2018');
    await typeDate(toBox(strip), '28 Dec 2018');
    // LME: Mon-Fri minus Christmas and Boxing Day = 24, 27, 28.
    expect(result(strip).textContent).toContain('3 days');
    expect(result(strip).textContent).toContain('2 holidays skipped');
    await userEvent.selectOptions(source(strip), mbll.referenceId);
    // MBLL: Wed and Fri; Wednesday 26 Dec is a holiday, Friday 28 counts.
    expect(result(strip).textContent).toContain('1 day');
    expect(result(strip).textContent).toContain('Wed, Fri · 1 holiday skipped');
  });

  it('AC3 03 Dec 2018 to 14 Dec 2018 gives 10 days for LME and 4 for MBLL; January 2019 gives 22 for LME', async () => {
    const strip = await openPage();
    await typeDate(fromBox(strip), '03 Dec 2018');
    await typeDate(toBox(strip), '14 Dec 2018');
    expect(within(result(strip)).getByText('10 days')).toBeTruthy();
    await userEvent.selectOptions(source(strip), mbll.referenceId);
    expect(within(result(strip)).getByText('4 days')).toBeTruthy();
    await userEvent.selectOptions(source(strip), lme.referenceId);
    await typeDate(fromBox(strip), '01 Jan 2019');
    await typeDate(toBox(strip), '31 Jan 2019');
    expect(within(result(strip)).getByText('22 days')).toBeTruthy();
    expect(result(strip).textContent).toContain('Mon–Fri · 1 holiday skipped');
  });

  it('AC4 the result follows every change of source or date without a button, in a live region', async () => {
    const strip = await openPage();
    const live = result(strip);
    expect(live.getAttribute('aria-live')).toBe('polite');
    // Defaults: the first active reference and today (Saturday 12 Dec 2026) for both dates.
    expect(source(strip)).toHaveValue(lme.referenceId);
    expect(fromBox(strip)).toHaveValue('12 Dec 2026');
    expect(toBox(strip)).toHaveValue('12 Dec 2026');
    expect(live.textContent).toBe('0 daysMon–Fri · no holidays in range');
    await typeDate(toBox(strip), '18 Dec 2026');
    expect(live.textContent).toBe('5 daysMon–Fri · no holidays in range');
    await typeDate(fromBox(strip), '14 Dec 2026');
    expect(live.textContent).toBe('5 daysMon–Fri · no holidays in range');
    await userEvent.selectOptions(source(strip), mbll.referenceId);
    expect(live.textContent).toBe('2 daysWed, Fri · no holidays in range');
  });

  it('AC5 From after To shows an inline message instead of a count', async () => {
    const strip = await openPage();
    await typeDate(fromBox(strip), '14 Dec 2018');
    await typeDate(toBox(strip), '03 Dec 2018');
    expect(result(strip).textContent).toBe('From is after To: choose a To date on or after From.');
    expect(within(result(strip)).queryByText(/days?$/)).toBeNull();
    // A date that is not a date yet does not count either.
    await typeDate(toBox(strip), '3 Dex');
    expect(result(strip).textContent).toBe('Enter a From and a To date to count.');
    // Fixing the order brings the count back.
    await typeDate(toBox(strip), '14 Dec 2018');
    expect(result(strip).textContent).toContain('1 day');
  });

  it("AC7 a card's Count days selects its source, keeps the dates, scrolls the strip into view and focuses From", async () => {
    const strip = await openPage();
    await typeDate(fromBox(strip), '03 Dec 2018');
    await typeDate(toBox(strip), '14 Dec 2018');
    const card = screen.getByRole('region', { name: mbll.referenceName });
    const button = within(card).getByRole('button', {
      name: `Count publication days for ${mbll.referenceName}`,
    });
    expect(button.textContent).toBe('Count days');
    await userEvent.click(button);
    expect(source(strip)).toHaveValue(mbll.referenceId);
    expect(fromBox(strip)).toHaveValue('03 Dec 2018');
    expect(toBox(strip)).toHaveValue('14 Dec 2018');
    expect(within(result(strip)).getByText('4 days')).toBeTruthy();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(strip);
    expect(document.activeElement).toBe(fromBox(strip));
    // Every source card has its own button.
    expect(
      within(screen.getByRole('region', { name: lme.referenceName })).getByRole('button', {
        name: `Count publication days for ${lme.referenceName}`,
      })
    ).toBeTruthy();
  });

  it('AC8 ?source=<reference id> preselects that source; an unknown id falls back to the first active reference', async () => {
    let strip = await openPage(`/settings/calendars?source=${mbll.referenceId}`);
    expect(source(strip)).toHaveValue(mbll.referenceId);
    expect(result(strip).textContent).toContain('Wed, Fri');
    cleanup();
    strip = await openPage('/settings/calendars?source=ref_unknown');
    expect(source(strip)).toHaveValue(lme.referenceId);
    expect(result(strip).textContent).toContain('Mon–Fri');
  });
});
