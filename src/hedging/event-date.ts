/**
 * The event date an event-dependent QP counts from. Pure and browser-safe.
 *
 * A QP that follows an event (the holding and title certificate, or the delivery) is resolved from the
 * event's CONFIRMED date when the contract holds it. Until then the line is still built, from the best
 * estimate, so no metal line is left without a price or hedging lines. Fallback order, first one set wins:
 *   1. the event's own confirmed date (`holding_title_date` / `delivery_date`)       -> confirmed
 *   2. the other event's date (title transfer and delivery are scheduled together)     -> estimated
 *   3. the expected delivery month, taken as the 15th of that month                    -> estimated
 *   4. the contract's start date (last resort)                                         -> estimated
 * An estimated QP is stored as such (`pricing_lines.qp_estimated`) and its hedging lines are never Fixed.
 */
import type { QpEvent } from '../contracts/contracts';

export interface EventDates {
  startDate: string;
  deliveryDate: string | null;
  holdingTitleDate: string | null;
  expectedDeliveryMonth: string | null;
}

export type EventDateSource =
  'confirmed' | 'other event date' | 'expected delivery month' | 'contract start date';

export interface EventDate {
  date: string;
  confirmed: boolean;
  source: EventDateSource;
}

export function bestEventDate(event: QpEvent, dates: EventDates): EventDate {
  const own = event === 'delivery' ? dates.deliveryDate : dates.holdingTitleDate;
  if (own) return { date: own, confirmed: true, source: 'confirmed' };
  const other = event === 'delivery' ? dates.holdingTitleDate : dates.deliveryDate;
  if (other) return { date: other, confirmed: false, source: 'other event date' };
  if (dates.expectedDeliveryMonth) {
    return {
      date: `${dates.expectedDeliveryMonth}-15`,
      confirmed: false,
      source: 'expected delivery month',
    };
  }
  return { date: dates.startDate, confirmed: false, source: 'contract start date' };
}
