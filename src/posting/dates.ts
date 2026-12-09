/**
 * System date and posting date for transactions.
 *
 * Every transaction table (contracts, receipts, analyses, invoices, quotes,
 * prices) has these two columns:
 *   system_date  TEXT NOT NULL DEFAULT (now_iso())
 *   posting_date TEXT NOT NULL            -- ISO calendar date, YYYY-MM-DD (UTC)
 * The system date is when the row was written and is never edited. The posting
 * date defaults to today, may be in the past (backdated, flagged in lists) and
 * may only be in the future when the organisation is in test mode.
 */
import { z } from 'zod';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True when the text is a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's calendar date in UTC as YYYY-MM-DD. */
export function today(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Today's calendar date in the browser's own time zone as YYYY-MM-DD: what a person typing a date
 * today means (`today` is UTC and can still be yesterday or already tomorrow for them).
 */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The calendar date (UTC) of a system date: an ISO date or timestamp. */
export function dateOf(systemDate: string): string {
  return systemDate.slice(0, 10);
}

/** A posting date before the day the row was written (system date) is backdated. */
export function isBackdated(postingDate: string, systemDate: string): boolean {
  return postingDate < dateOf(systemDate);
}

export const FUTURE_POSTING_MESSAGE =
  'Posting date cannot be in the future unless the organisation is in test mode';

/** Clocks run up to 14 hours ahead of UTC (UTC+14), so "today" somewhere can be one day after UTC's. */
const LATEST_UTC_OFFSET_MS = 14 * 60 * 60 * 1000;

/**
 * The latest date that is still today in some time zone: a person's own today (the default the
 * browser fills in, `localToday`) is never later than this.
 */
export function latestToday(now: Date = new Date()): string {
  return today(new Date(now.getTime() + LATEST_UTC_OFFSET_MS));
}

/**
 * Validates a posting date. Empty or missing means today (UTC); past dates are
 * accepted; future dates are refused unless `testMode` is on. "Future" means
 * after today in every time zone, so a person's own local today is accepted
 * even when UTC is still on yesterday.
 */
export function postingDateSchema({
  testMode,
  today: todayDate,
  now = new Date(),
}: {
  testMode: boolean;
  today?: string;
  now?: Date;
}) {
  const defaultDate = todayDate ?? today(now);
  const latestDate = todayDate ?? latestToday(now);
  return z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : defaultDate))
    .refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)')
    .refine((v) => testMode || !isIsoDate(v) || v <= latestDate, FUTURE_POSTING_MESSAGE);
}
