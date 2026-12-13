import { getCalendar } from '../calendars/calendars.server.js';
import { publicationDays } from '../calendars/publication-days.js';
import { contractQpMonth, type PricingCondition } from '../contracts/contracts.js';
import { priceOn } from '../prices/prices.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, div, type Amount } from '../units/decimal.js';

export interface QpPrice {
  /** USD per kg, exact (unrounded). */
  priceKg: Amount;
  /** The quotational period actually used (inclusive ISO dates). */
  from: string;
  to: string;
  /** How many published prices went into the average. */
  count: number;
}

/** `month` (YYYY-MM) moved by `months`. */
export function addMonths(month: string, months: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * The quotational-period price of a pricing condition, from the prices published for its metal
 * reference (read now, never cached). For a final invoice the contract's final line applies as written
 * (QP month = delivery month + offset, or the event month once known). For a provisional invoice the
 * provisional line applies as written (`kind: 'final'` here); with no provisional line the final line's
 * rule applies to the delivery month itself (offset 0, `kind: 'provisional'`): the price known when the
 * provisional invoice is made.
 *   spot                    the price of the delivery date (the latest earlier one when none)
 *   first_n_business_days   the average of the prices of the first n publication days of the month
 *   month_average           the average of the prices of the month (the stated month when the contract names one)
 *   fixed_month             the average of the prices of the fixed month
 * Null when no price is published in the period.
 */
export async function qpPrice(
  tenant: Tenant,
  condition: Pick<
    PricingCondition,
    'metalReferenceId' | 'qpRule' | 'qpN' | 'qpOffset' | 'qpMonth' | 'qpEvent'
  >,
  context: { kind: 'provisional' | 'final'; deliveryDate: string | null; invoiceDate: string }
): Promise<QpPrice | null> {
  const anchor = context.deliveryDate ?? context.invoiceDate;
  if (condition.qpRule === 'spot') {
    const price = await priceOn(tenant, condition.metalReferenceId, anchor);
    return price
      ? { priceKg: amount(price.value), from: price.date, to: price.date, count: 1 }
      : null;
  }
  // An event month is known once the event's date is recorded (qpMonth then holds event month + offset);
  // until then there is no period to average. A provisional invoice that falls back on the final line
  // uses the delivery month itself, as for any other rule.
  const eventBased = Boolean(condition.qpEvent) && context.kind === 'final';
  if (eventBased && !condition.qpMonth) return null;
  // A month the contract names (fixed_month, or a month average of a stated month: bug 6b1f1136) is used
  // as it is, for both kinds, like fixed_month always was.
  const month =
    eventBased && condition.qpMonth
      ? condition.qpMonth
      : (contractQpMonth(condition) ??
        addMonths(
          anchor.slice(0, 7),
          context.kind === 'provisional' ? 0 : (condition.qpOffset ?? 0)
        ));
  const { from, to } = monthRange(month);
  const rows = await tenant.db.query<{ date: string; value: string }>(
    `SELECT price_date AS date, value::text AS value FROM prices
      WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date >= $3 AND price_date <= $4
        AND review_status <> 'flagged'
      ORDER BY price_date`,
    [tenant.organisationId, condition.metalReferenceId, from, to]
  );
  let used = rows;
  if (condition.qpRule === 'first_n_business_days') {
    const calendar = await getCalendar(tenant, condition.metalReferenceId);
    const n = condition.qpN ?? 0;
    if (calendar && calendar.weekdays.length > 0) {
      const days = new Set(publicationDays(calendar, from, to).slice(0, n));
      used = rows.filter((r) => days.has(r.date));
    } else {
      used = rows.slice(0, n);
    }
  }
  if (used.length === 0) return null;
  const sum = used.reduce((total, r) => add(total, amount(r.value)), amount('0'));
  return {
    priceKg: div(sum, amount(String(used.length))),
    from: used[0]?.date ?? from,
    to: used[used.length - 1]?.date ?? to,
    count: used.length,
  };
}
