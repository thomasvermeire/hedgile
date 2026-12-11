import type { Tenant } from '../tenancy/tenant.js';
import { qpParamsSchema, resolveQp, type QpParams, type QpRule, type ResolvedQp } from './qp.js';
import { aggregateStatus, averagePrice, type PriceStatus } from './quote-price.js';
import { priceQuoteDays, quoteDaysOf } from './quotes.server.js';

/** What the provisional QP gives for the provisional invoice. It is not stored and has no hedging lines. */
export interface ProvisionalPrice {
  referenceId: string;
  qpRule: QpRule;
  qpMonth: string;
  qpStart: string;
  qpEnd: string;
  quoteDays: string[];
  /** USD per kg of metal (12 decimals): the average of the quote days (the day's price for a spot QP). */
  price: string | null;
  status: PriceStatus;
}

/**
 * Prices a provisional QP (normally the first ten business days of the Holding & Title month) so the
 * provisional invoice can be computed and verified. It reads prices and the reference's calendar
 * only: nothing is written, so provisional prices never reach the hedging lines or the Metal Report.
 */
export async function priceProvisionalQp(
  tenant: Tenant,
  referenceId: string,
  qpRule: QpRule,
  qpParams: QpParams
): Promise<ProvisionalPrice> {
  const qp = resolveQp(qpRule, qpParamsSchema.parse(qpParams));
  const { days } = await quoteDaysOf(tenant, referenceId, qp);
  const prices = await priceQuoteDays(tenant, referenceId, days);
  return {
    referenceId,
    qpRule,
    qpMonth: qp.month,
    qpStart: qp.start,
    qpEnd: qp.end,
    quoteDays: days,
    price: averagePrice(prices.map((p) => p.price)),
    status: aggregateStatus(prices.map((p) => p.status)),
  };
}

/** The price of an already resolved QP (the stored QP dates of a provisional pricing line), read now. */
export async function priceResolvedQp(
  tenant: Tenant,
  referenceId: string,
  qp: ResolvedQp
): Promise<{ price: string | null; status: PriceStatus }> {
  const { days } = await quoteDaysOf(tenant, referenceId, qp);
  const prices = await priceQuoteDays(tenant, referenceId, days);
  return {
    price: averagePrice(prices.map((p) => p.price)),
    status: aggregateStatus(prices.map((p) => p.status)),
  };
}
