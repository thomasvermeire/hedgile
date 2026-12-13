import { getCalendar } from '../calendars/calendars.server.js';
import type { ReferenceCalendar } from '../calendars/calendars.server.js';
import { publicationDays } from '../calendars/publication-days.js';
import { pricesOn } from '../prices/prices.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { quotePriceOf, type QuotePrice } from './quote-price.js';
import type { ResolvedQp } from './qp.js';

export class UnknownReferenceError extends Error {
  constructor(referenceId: string) {
    super(`Unknown metal reference ${referenceId}`);
    this.name = 'UnknownReferenceError';
  }
}

export class NoQuoteDaysError extends Error {
  constructor(referenceName: string, start: string, end: string) {
    super(`${referenceName} publishes no price between ${start} and ${end}`);
    this.name = 'NoQuoteDaysError';
  }
}

/**
 * The quote days of a QP on a reference's publication calendar: every publishing day of an AVG
 * period; the day itself for a spot QP (even when nothing is published that day: the last known
 * price is taken). Throws NoQuoteDaysError when an AVG period holds no publishing day.
 */
export async function quoteDaysOf(
  tenant: Tenant,
  referenceId: string,
  qp: ResolvedQp,
  /** Reads the calendar (a caller that builds several lines passes a memoised one). */
  calendarOf: (referenceId: string) => Promise<ReferenceCalendar | null> = (id) =>
    getCalendar(tenant, id)
): Promise<{ referenceName: string; days: string[] }> {
  const calendar = await calendarOf(referenceId);
  if (!calendar) throw new UnknownReferenceError(referenceId);
  if (qp.type === 'spot') return { referenceName: calendar.referenceName, days: [qp.start] };
  const days = publicationDays(calendar, qp.start, qp.end);
  if (days.length === 0) throw new NoQuoteDaysError(calendar.referenceName, qp.start, qp.end);
  return { referenceName: calendar.referenceName, days };
}

/** The price of each quote day (KNOWN, LAST_KNOWN or UNPRICED), read now in one query. Tenant-scoped. */
export async function priceQuoteDays(
  tenant: Tenant,
  referenceId: string,
  days: readonly string[]
): Promise<QuotePrice[]> {
  return (await pricesOn(tenant, referenceId, days)).map(quotePriceOf);
}
