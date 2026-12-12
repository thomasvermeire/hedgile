/**
 * The "Count publication days" strip of Settings > Calendars, its pure rules (browser-safe).
 *
 * The count is `countPublicationDays`, the same function the hedging line split uses (through
 * `publicationDays`), so the number shown is the number of hedging lines that QP would get.
 */
import { isIsoDate } from '../posting/dates.js';
import { MAX_CHECK_DAYS } from './inputs.js';
import {
  countPublicationDays,
  WEEKDAY_LABELS,
  type PublicationCalendar,
} from './publication-days.js';

/** The reference a page opened with `?source=<id>` counts for; an unknown id falls back to the first. */
export function pickSource(
  calendars: ReadonlyArray<{ referenceId: string }>,
  wanted: string | null | undefined
): string {
  const match = calendars.find((c) => c.referenceId === wanted);
  return (match ?? calendars[0])?.referenceId ?? '';
}

/** "Mon–Fri", "Wed, Fri", "Mon–Wed, Sat"; runs of three days or more are written as a range. */
export function weekdaysText(weekdays: readonly number[]): string {
  const days = [...new Set(weekdays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (days.length === 0) return 'No publishing weekdays';
  const label = (d: number) => WEEKDAY_LABELS[d - 1] as string;
  const parts: string[] = [];
  let start = 0;
  for (let i = 1; i <= days.length; i++) {
    if (i < days.length && days[i] === (days[i - 1] as number) + 1) continue;
    const run = days.slice(start, i);
    if (run.length >= 3)
      parts.push(`${label(run[0] as number)}–${label(run[run.length - 1] as number)}`);
    else parts.push(...run.map(label));
    start = i;
  }
  return parts.join(', ');
}

export type DayCount =
  | { ok: true; days: number; holidaysSkipped: number; text: string; note: string }
  | { ok: false; message: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * How many days `calendar` publishes from `from` to `to` (inclusive ISO dates), with the weekdays
 * and the holidays it skipped ('Mon–Fri · 2 holidays skipped'); a message instead when the range
 * cannot be counted (a date missing, From after To, longer than ten years).
 */
export function countDays(calendar: PublicationCalendar, from: string, to: string): DayCount {
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return { ok: false, message: 'Enter a From and a To date to count.' };
  }
  if (from > to)
    return { ok: false, message: 'From is after To: choose a To date on or after From.' };
  if (Date.parse(to) - Date.parse(from) > MAX_CHECK_DAYS * 86_400_000) {
    return { ok: false, message: 'Choose a range of at most 10 years.' };
  }
  const days = countPublicationDays(calendar, from, to);
  const holidaysSkipped =
    countPublicationDays({ weekdays: calendar.weekdays, holidays: [] }, from, to) - days;
  const skipped =
    holidaysSkipped === 0
      ? 'no holidays in range'
      : `${plural(holidaysSkipped, 'holiday', 'holidays')} skipped`;
  return {
    ok: true,
    days,
    holidaysSkipped,
    text: plural(days, 'day', 'days'),
    note: `${weekdaysText(calendar.weekdays)} · ${skipped}`,
  };
}
