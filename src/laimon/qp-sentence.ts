/**
 * A quotational period (QP) as one sentence (browser-safe, pure): what the review screen shows for a
 * pricing line and as the "Reads as" line while it is edited. Display only: the contract module owns
 * the rules.
 *
 *   fixed month          "Average of April 2019 (fixed month)"
 *   first n business days "Average of the first 10 business days of the month of the holding title certificate (M+0)"
 *   month average        "Average of the month after the holding title certificate (M+1)"
 *   month average of a stated month "Average of April 2019" (M+ added to the month)
 */
import { qpEventLabels, type QpEvent } from '../contracts/contracts';
import { addMonths } from '../hedging/qp';

export interface QpValues {
  qpRule?: string;
  qpN?: string;
  qpOffset?: string;
  qpMonth?: string;
  qpEvent?: string;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2019-04" -> "April 2019"; anything else as it is. */
export function monthName(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month.trim());
  return match ? `${MONTHS[Number(match[2]) - 1]} ${match[1]}` : month.trim();
}

function eventWords(event: string | undefined): string | null {
  const known = event as QpEvent | undefined;
  return known && known in qpEventLabels ? `the ${qpEventLabels[known].toLowerCase()}` : null;
}

/** The month the QP is in, relative to the event (or the delivery month): "the month after the delivery month". */
function monthWords(offset: number, event: string | undefined): string {
  const anchor = eventWords(event);
  if (offset === 0) return anchor ? `the month of ${anchor}` : 'the delivery month';
  const origin = anchor ?? 'the delivery month';
  return offset === 1 ? `the month after ${origin}` : `the month ${offset} months after ${origin}`;
}

/** The QP of a pricing line as a sentence; empty when the rule is not chosen yet. */
export function qpSentence(v: QpValues): string {
  const offset = /^\d+$/.test((v.qpOffset ?? '').trim()) ? Number(v.qpOffset) : 0;
  const month = monthWords(offset, v.qpEvent || undefined);
  switch (v.qpRule) {
    case 'spot':
      return 'Spot price';
    case 'fixed_month': {
      const fixed = (v.qpMonth ?? '').trim();
      return fixed ? `Average of ${monthName(fixed)} (fixed month)` : 'Average of a fixed month';
    }
    case 'first_n_business_days': {
      const n = (v.qpN ?? '').trim();
      return `Average of the first ${n || '?'} business days of ${month} (M+${offset})`;
    }
    case 'month_average': {
      // A stated calendar month (no event) is the average of that month, plus M+ (bug 6b1f1136).
      const stated = (v.qpMonth ?? '').trim();
      if (!v.qpEvent && /^\d{4}-(0[1-9]|1[0-2])$/.test(stated)) {
        return `Average of ${monthName(addMonths(stated, offset))}`;
      }
      return `Average of ${month} (M+${offset})`;
    }
    default:
      return '';
  }
}

/** Which inputs the rule needs: n days, M+ offset, event, month (fixed_month, or month_average of a stated month). */
export function qpInputsFor(rule: string | undefined): {
  n: boolean;
  offset: boolean;
  event: boolean;
  month: boolean;
} {
  return {
    n: rule === 'first_n_business_days',
    offset: rule === 'first_n_business_days' || rule === 'month_average',
    event: rule === 'first_n_business_days' || rule === 'month_average',
    month: rule === 'fixed_month' || rule === 'month_average',
  };
}

/** The line's QP values with those the rule does not use cleared, as they are posted. */
export function clearUnusedQp<T extends QpValues>(values: T): T {
  const used = qpInputsFor(values.qpRule);
  return {
    ...values,
    qpN: used.n ? (values.qpN ?? '') : '',
    qpOffset: used.offset ? (values.qpOffset ?? '') : '',
    qpEvent: used.event ? (values.qpEvent ?? '') : '',
    qpMonth: used.month ? (values.qpMonth ?? '') : '',
  };
}
