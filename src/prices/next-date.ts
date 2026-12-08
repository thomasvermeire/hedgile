import { dayNumber, isoFromDay } from './chart-window.js';
import type { PublicationCalendar } from '../calendars/publication-days.js';
import { publicationDays } from '../calendars/publication-days.js';

/** How far ahead to look for a publishing day; a calendar with none in a year publishes on no day. */
const LOOKAHEAD_DAYS = 400;

/**
 * The first day after `after` (ISO date, exclusive) on which the calendar publishes: its weekdays
 * minus its holidays. Null when the calendar has no publishing day in the next 400 days
 * (for example a reference whose weekdays are not set). Pure.
 */
export function nextPublicationDay(calendar: PublicationCalendar, after: string): string | null {
  const from = isoFromDay(dayNumber(after) + 1);
  const to = isoFromDay(dayNumber(after) + LOOKAHEAD_DAYS);
  return publicationDays(calendar, from, to)[0] ?? null;
}
