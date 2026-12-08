/**
 * Quotational period (QP) rules: which dates a metal price is averaged (or fixed) over.
 * Pure and browser-safe: calendar dates are ISO text (YYYY-MM-DD) handled in UTC.
 *
 * - `first_ten_business_days`: the first ten Monday-to-Friday days of the month of the event date
 *   (the Holding & Title date). Used for the PROVISIONAL QP: 03-14/12/2018 for a December event.
 * - `m_plus_1`: the whole month after the month of the event date. The FINAL QP of nickel
 *   (event 13/12/2018 gives January 2019).
 * - `fixed_month`: one named month, e.g. April 2019 (the FINAL QP of cobalt).
 * - `spot`: a single day; the start equals the end.
 *
 * The final QP alone drives the hedging lines and the exposure (decided 14/11); the provisional QP
 * only prices the provisional invoice.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';

export const QP_RULES = ['first_ten_business_days', 'm_plus_1', 'fixed_month', 'spot'] as const;
export type QpRule = (typeof QP_RULES)[number];
export const QP_KINDS = ['final', 'provisional'] as const;
export type QpKind = (typeof QP_KINDS)[number];

export const QP_RULE_LABELS: Record<QpRule, string> = {
  first_ten_business_days: 'First ten business days',
  m_plus_1: 'M+1',
  fixed_month: 'Fixed month',
  spot: 'Spot',
};

const isoDate = z.string().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');
const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month such as 2019-01');

/** What each rule needs: an event date, a month, or a spot date. */
export const qpParamsSchema = z.object({
  eventDate: isoDate.optional(),
  month: monthText.optional(),
  spotDate: isoDate.optional(),
});
export type QpParams = z.infer<typeof qpParamsSchema>;

export interface ResolvedQp {
  /** AVG: the average over the quote days of the period; Spot: the price on one day. */
  type: 'avg' | 'spot';
  month: string;
  start: string;
  end: string;
}

export class QpParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QpParamsError';
  }
}

const DAY_MS = 86_400_000;

function need<T>(value: T | undefined, what: string, rule: QpRule): T {
  if (value === undefined) throw new QpParamsError(`QP rule ${rule} needs ${what}`);
  return value;
}

function lastDayOf(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
}

function nextMonth(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 7);
}

/** The first `count` Monday-to-Friday days of a month, ascending (contract business days: no market holidays). */
export function firstBusinessDays(month: string, count = 10): string[] {
  const days: string[] = [];
  const end = Date.parse(`${lastDayOf(month)}T00:00:00Z`);
  for (
    let ms = Date.parse(`${month}-01T00:00:00Z`);
    ms <= end && days.length < count;
    ms += DAY_MS
  ) {
    const weekday = new Date(ms).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(new Date(ms).toISOString().slice(0, 10));
  }
  return days;
}

/** The QP a rule gives for its parameters. Throws QpParamsError when a parameter is missing. */
export function resolveQp(rule: QpRule, rawParams: QpParams): ResolvedQp {
  const params = qpParamsSchema.parse(rawParams);
  switch (rule) {
    case 'first_ten_business_days': {
      const month = need(params.eventDate, 'an event date', rule).slice(0, 7);
      const days = firstBusinessDays(month);
      return { type: 'avg', month, start: days[0] as string, end: days[days.length - 1] as string };
    }
    case 'm_plus_1': {
      const month = nextMonth(need(params.eventDate, 'an event date', rule).slice(0, 7));
      return { type: 'avg', month, start: `${month}-01`, end: lastDayOf(month) };
    }
    case 'fixed_month': {
      const month = need(params.month, 'a month', rule);
      return { type: 'avg', month, start: `${month}-01`, end: lastDayOf(month) };
    }
    case 'spot': {
      const day = need(params.spotDate, 'a spot date', rule);
      return { type: 'spot', month: day.slice(0, 7), start: day, end: day };
    }
  }
}
