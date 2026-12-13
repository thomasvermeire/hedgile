/**
 * Quotational period (QP) rules: which dates a metal price is averaged (or fixed) over.
 * Pure and browser-safe: calendar dates are ISO text (YYYY-MM-DD) handled in UTC.
 * The rules are the ones a contract's pricing conditions carry (src/contracts):
 *
 * - `first_n_business_days`: the first n Monday-to-Friday days of the QP month. n = 10 and offset 0 is the
 *   PROVISIONAL QP of the workbook: 03-14/12/2018 for a December event.
 * - `month_average`: the whole QP month. Offset 1 (M+1) is the FINAL QP of nickel (event 13/12/2018
 *   gives January 2019).
 *   With `month` given (a month the contract names, no event) it is the whole of that month, exactly as
 *   `fixed_month` (bug 6b1f1136: P118317's cobalt final is the month average of April 2019).
 * - `fixed_month`: one named month, e.g. April 2019.
 * - `spot`: the price on one day (the event date); the start equals the end.
 * For the first two the QP month is the month of the event date (the delivery / Holding & Title date)
 * plus the offset (M = 0, M+1 = 1, ...).
 *
 * The final QP alone drives the hedging lines and the exposure (decided 14/11); the provisional QP
 * only prices the provisional invoice.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';

export const QP_RULES = ['spot', 'first_n_business_days', 'month_average', 'fixed_month'] as const;
export type QpRule = (typeof QP_RULES)[number];
export const QP_KINDS = ['final', 'provisional'] as const;
export type QpKind = (typeof QP_KINDS)[number];

const isoDate = z.string().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');
const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month such as 2019-01');

/** What each rule needs: the event date (delivery) for relative months and spot, a month, n and the offset. */
export const qpParamsSchema = z.object({
  eventDate: isoDate.optional(),
  month: monthText.optional(),
  n: z.number().int().min(1).max(31).optional(),
  offset: z.number().int().min(0).max(24).optional(),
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

/** "2019-03" plus 1 -> "2019-04". */
export function addMonths(month: string, offset: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7);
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
  const relativeMonth = () =>
    addMonths(need(params.eventDate, 'an event date', rule).slice(0, 7), params.offset ?? 0);
  switch (rule) {
    case 'first_n_business_days': {
      const month = relativeMonth();
      const days = firstBusinessDays(month, need(params.n, 'the number of business days', rule));
      return { type: 'avg', month, start: days[0] as string, end: days[days.length - 1] as string };
    }
    case 'month_average': {
      const month = params.month ?? relativeMonth();
      return { type: 'avg', month, start: `${month}-01`, end: lastDayOf(month) };
    }
    case 'fixed_month': {
      const month = need(params.month, 'a month', rule);
      return { type: 'avg', month, start: `${month}-01`, end: lastDayOf(month) };
    }
    case 'spot': {
      const day = need(params.eventDate, 'an event date', rule);
      return { type: 'spot', month: day.slice(0, 7), start: day, end: day };
    }
  }
}
