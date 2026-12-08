// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarCard, calendarSummary } from './CalendarCard';
import type { CalendarChange, ReferenceCalendar } from './types';

afterEach(cleanup);

const lme: ReferenceCalendar = {
  referenceId: 'ref_lme',
  referenceName: 'LME Nickel Cash',
  metal: 'Nickel',
  weekdays: [1, 2, 3, 4, 5],
  holidays: ['2018-12-25', '2018-12-26'],
  holidayList: [
    { date: '2018-12-25', name: 'Christmas Day' },
    { date: '2018-12-26', name: null },
  ],
};

function show(opts: { isAdmin?: boolean; changes?: CalendarChange[]; sent?: FormData[] } = {}) {
  const action = vi.fn(async ({ request }: { request: Request }) => {
    opts.sent?.push(await request.formData());
    return { ok: true };
  });
  const router = createMemoryRouter(
    [
      {
        path: '/settings/calendars',
        action,
        element: (
          <CalendarCard
            calendar={lme}
            isAdmin={opts.isAdmin ?? true}
            changes={opts.changes ?? []}
          />
        ),
      },
    ],
    { initialEntries: ['/settings/calendars'] }
  );
  render(<RouterProvider router={router} />);
  return action;
}

describe('CalendarCard', () => {
  it('AC1: one card per reference holds its publication days and holidays side by side', () => {
    show();
    const card = screen.getByRole('region', { name: 'LME Nickel Cash' });
    const body = card.querySelector('.calendar-card__body');
    expect(body?.children).toHaveLength(2);
    const left = body!.children[0] as HTMLElement;
    const right = body!.children[1] as HTMLElement;
    expect(within(left).getByRole('group', { name: 'Publishes on' })).toBeTruthy();
    expect(within(right).getByText('Holidays')).toBeTruthy();
    expect(within(card).getByText('Nickel')).toBeTruthy();
  });

  it('AC2: weekdays are one set of toggle buttons; a click saves at once with the new set', async () => {
    const sent: FormData[] = [];
    const action = show({ sent });
    const group = screen.getByRole('group', { name: 'Publishes on' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'true',
      'true',
      'true',
      'true',
      'false',
      'false',
    ]);
    fireEvent.click(within(group).getByRole('button', { name: 'Sat' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(sent[0]?.get('intent')).toBe('weekdays');
    expect(sent[0]?.get('referenceId')).toBe('ref_lme');
    expect(sent[0]?.getAll('weekday')).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('AC2: members see the days but cannot click them', () => {
    show({ isAdmin: false });
    const group = screen.getByRole('group', { name: 'Publishes on' });
    for (const b of within(group).getAllByRole('button')) expect(b).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
  });

  it('AC2: recent changes list who, when, old and new value', () => {
    show({
      changes: [
        {
          id: 'a1',
          referenceId: 'ref_lme',
          action: 'calendar.weekdays_changed',
          at: '2026-12-08T10:15:00.000Z',
          userName: 'Hannah',
          userEmail: null,
          details: { oldWeekdays: [1, 2, 3, 4, 5], weekdays: [1, 2, 3, 4, 5, 6] },
        },
      ],
    });
    expect(
      screen.getByText(/Publication days: Mon, Tue, Wed, Thu, Fri → Mon, Tue, Wed, Thu, Fri, Sat/)
    ).toBeTruthy();
    expect(screen.getByText(/Hannah · 2026-12-08 10:15/)).toBeTruthy();
  });

  it('AC3: there is no checkbox row and no Save weekdays button', () => {
    show();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Save weekdays/ })).toBeNull();
  });

  it('AC4: holidays are one line each with an icon remove button; adding is date, name and Add', async () => {
    const sent: FormData[] = [];
    show({ sent });
    const items = document.querySelectorAll('.calendar__holidays li');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('2018-12-25');
    expect(items[0]?.textContent).toContain('Christmas Day');
    const remove = screen.getByRole('button', {
      name: 'Remove holiday 2018-12-25 from LME Nickel Cash',
    });
    expect(remove).toHaveClass('icon-button');
    expect(remove.textContent).toBe('');
    const add = document.querySelector('.calendar__add-row') as HTMLElement;
    expect(within(add).getByLabelText('Name (optional)')).toBeTruthy();
    fireEvent.change(within(add).getByLabelText('Date'), { target: { value: '2019-01-01' } });
    fireEvent.click(within(add).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.get('intent')).toBe('add-holiday');
    expect(sent[0]?.get('date')).toBe('2019-01-01');
    fireEvent.click(remove);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.get('intent')).toBe('remove-holiday');
    expect(sent[1]?.get('date')).toBe('2018-12-25');
  });

  it('AC5: the summary badge shows the days per week and the holidays', () => {
    show();
    expect(screen.getByText('5 days a week · 2 holidays')).toBeTruthy();
    expect(calendarSummary({ weekdays: [3], holidays: ['2018-12-26'] })).toBe(
      '1 day a week · 1 holiday'
    );
    expect(calendarSummary({ weekdays: [1, 2, 3, 4, 5, 6, 7], holidays: [] })).toBe(
      '7 days a week · 0 holidays'
    );
  });
});
