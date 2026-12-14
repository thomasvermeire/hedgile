/** What the contract form works out in the browser (pure, display only): tabs, row names, error mapping. */
import { qpRuleText, type QpEvent, type QpRule } from './contracts';

export const formTabs = [
  { id: 'details', label: 'Details' },
  { id: 'item', label: 'Item and quality' },
  { id: 'pricing-conditions', label: 'Pricing conditions' },
  { id: 'charges', label: 'Charges and limits' },
] as const;
export type FormTabId = (typeof formTabs)[number]['id'];

/** The tab that holds the field a server error (an issue path like `items.0.pricing.1.qpN`) is about. */
export function errorTab(key: string): FormTabId {
  if (key.startsWith('items.0.pricing')) return 'pricing-conditions';
  // Quantity basis and tolerance holder are edited with the other contract terms on Details.
  if (/^items\.0\.(quantityBasis|quantityBasisElement|toleranceOption)$/.test(key))
    return 'details';
  if (key === 'originCountry' || key === 'originText') return 'item';
  if (key === 'items' || key.startsWith('items.')) return 'item';
  if (key.startsWith('charges') || key.startsWith('containerLimits')) return 'charges';
  if (key.startsWith('otherConditions') || key.startsWith('penalties')) return 'pricing-conditions';
  return 'details';
}

/** The tabs that have at least one error. */
export function tabsWithErrors(errors: Partial<Record<string, string>>): Set<FormTabId> {
  return new Set(
    Object.entries(errors)
      .filter(([, message]) => Boolean(message))
      .map(([key]) => errorTab(key))
  );
}

/** "Nickel · LME Nickel Cash", or "Choose a reference" while the row has none. Never a number. */
export function pricingRowTitle(reference: { metal: string; name: string } | null): string {
  return reference ? `${reference.metal} · ${reference.name}` : 'Choose a reference';
}

/** Which of the QP fields the rule uses; the others are disabled and not sent. */
export function qpFieldsUsed(rule: QpRule): { n: boolean; offset: boolean; month: boolean } {
  return {
    n: rule === 'first_n_business_days',
    offset: rule === 'first_n_business_days' || rule === 'month_average',
    // month_average takes a stated calendar month too (bug 6b1f1136), or the delivery / event month + M+.
    month: rule === 'fixed_month' || rule === 'month_average',
  };
}

/** The rule of a row in words, from what is typed ("First 10 business days of M+1"). */
export function pricingRowRule(row: {
  qpRule: QpRule;
  qpN: string;
  qpOffset: string;
  qpMonth: string;
  qpEvent?: QpEvent | '';
}): string {
  const used = qpFieldsUsed(row.qpRule);
  const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : null);
  return qpRuleText({
    qpRule: row.qpRule,
    qpN: used.n ? int(row.qpN) : null,
    qpOffset: used.offset ? int(row.qpOffset) : null,
    qpMonth: used.month && row.qpMonth.trim() ? row.qpMonth.trim() : null,
    qpEvent: used.offset && row.qpEvent ? row.qpEvent : null,
  });
}

/**
 * The index a row has in the body that is sent: rows with nothing typed are left out, so the server
 * reports the nth sent row. Null for a row that is not sent.
 */
export function sentIndex(blank: boolean[], index: number): number | null {
  if (blank[index]) return null;
  return blank.slice(0, index).filter((b) => !b).length;
}
