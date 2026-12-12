import { describe, expect, it } from 'vitest';
import { splitQuantity } from '../hedging/split';
import { countDays, pickSource, weekdaysText } from './count-days';
import { publicationDays } from './publication-days';

// The seeded calendars (migrations 0001 and 0004).
const lme = {
  weekdays: [1, 2, 3, 4, 5],
  holidays: [
    '2018-12-25',
    '2018-12-26',
    '2019-01-01',
    '2019-04-19',
    '2019-04-22',
    '2019-05-06',
    '2019-05-27',
    '2019-08-26',
  ],
};
const mbll = { weekdays: [3, 5], holidays: ['2018-12-26', '2019-04-19'] };

const days = (r: ReturnType<typeof countDays>) => (r.ok ? r.days : null);

describe('countDays (Count publication days strip)', () => {
  it('AC3 03 Dec 2018 to 14 Dec 2018 gives 10 days for LME and 4 for MBLL; January 2019 gives 22 for LME', () => {
    expect(countDays(lme, '2018-12-03', '2018-12-14')).toMatchObject({
      ok: true,
      days: 10,
      text: '10 days',
    });
    expect(countDays(mbll, '2018-12-03', '2018-12-14')).toMatchObject({
      ok: true,
      days: 4,
      text: '4 days',
    });
    expect(countDays(lme, '2019-01-01', '2019-01-31')).toMatchObject({
      ok: true,
      days: 22,
      text: '22 days',
    });
  });

  it('AC2 the count uses the chosen calendar: its weekdays and its holidays', () => {
    // Same range, other calendar, other answer; a holiday off a publishing weekday changes nothing.
    expect(days(countDays(lme, '2018-12-24', '2018-12-28'))).toBe(3);
    expect(days(countDays(mbll, '2018-12-24', '2018-12-28'))).toBe(1);
    expect(days(countDays({ weekdays: [3, 5], holidays: [] }, '2018-12-24', '2018-12-28'))).toBe(2);
    expect(days(countDays({ weekdays: [], holidays: [] }, '2018-12-24', '2018-12-28'))).toBe(0);
  });

  it('AC4 the note names the weekdays and the holidays skipped', () => {
    expect(countDays(lme, '2018-12-03', '2018-12-14')).toMatchObject({
      note: 'Mon–Fri · no holidays in range',
      holidaysSkipped: 0,
    });
    expect(countDays(lme, '2018-12-17', '2019-01-04')).toMatchObject({
      note: 'Mon–Fri · 3 holidays skipped',
      holidaysSkipped: 3,
    });
    expect(countDays(mbll, '2018-12-24', '2018-12-28')).toMatchObject({
      text: '1 day',
      note: 'Wed, Fri · 1 holiday skipped',
    });
    // A holiday on a day the source does not publish anyway is not "skipped".
    expect(countDays(mbll, '2018-12-25', '2018-12-25')).toMatchObject({ holidaysSkipped: 0 });
    expect(weekdaysText([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(weekdaysText([3, 5])).toBe('Wed, Fri');
    expect(weekdaysText([1, 2, 3, 6])).toBe('Mon–Wed, Sat');
    expect(weekdaysText([6, 7])).toBe('Sat, Sun');
    expect(weekdaysText([1, 2, 3, 4, 5, 6, 7])).toBe('Mon–Sun');
    expect(weekdaysText([])).toBe('No publishing weekdays');
  });

  it('AC5 From after To gives a message instead of a count; so do a missing date and a range over 10 years', () => {
    expect(countDays(lme, '2018-12-14', '2018-12-03')).toEqual({
      ok: false,
      message: 'From is after To: choose a To date on or after From.',
    });
    expect(countDays(lme, '', '2018-12-03')).toMatchObject({ ok: false });
    expect(countDays(lme, '2018-02-30', '2018-12-03')).toMatchObject({ ok: false });
    expect(countDays(lme, '2000-01-01', '2020-01-01')).toEqual({
      ok: false,
      message: 'Choose a range of at most 10 years.',
    });
    // The same day as From and To is one day, not an error.
    expect(days(countDays(lme, '2018-12-14', '2018-12-14'))).toBe(1);
  });

  it('AC6 the count equals the number of hedging lines the split makes for the same source and QP', () => {
    for (const [calendar, from, to] of [
      [lme, '2019-01-01', '2019-01-31'],
      [mbll, '2019-04-01', '2019-04-30'],
      [lme, '2018-12-01', '2018-12-31'],
      [mbll, '2018-12-03', '2018-12-14'],
    ] as const) {
      const lines = splitQuantity('355000', publicationDays(calendar, from, to));
      expect(days(countDays(calendar, from, to))).toBe(lines.length);
    }
  });

  it('AC8 ?source picks that reference; unknown or missing falls back to the first active one', () => {
    const calendars = [{ referenceId: 'ref_lme' }, { referenceId: 'ref_mb' }];
    expect(pickSource(calendars, 'ref_mb')).toBe('ref_mb');
    expect(pickSource(calendars, 'ref_unknown')).toBe('ref_lme');
    expect(pickSource(calendars, null)).toBe('ref_lme');
    expect(pickSource([], 'ref_mb')).toBe('');
  });
});
