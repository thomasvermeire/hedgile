import { incotermText } from '../contracts/incoterms';
import { countryLabel } from '../ui/countries';
import { formatDate } from '../ui/format';
import { monthName } from './qp-sentence';

/**
 * How the read-only lines of the review screen word what is in the form (browser-safe, pure). Empty
 * text means "not set": the screen shows it grey and opens the line for editing.
 */

export interface QuantityValues {
  quantity?: string;
  unit?: string;
  quantityBasis?: string;
  quantityBasisElement?: string;
}

/** "355 mt contained Ni", "355 mt wet product", "355 mt"; empty without a quantity. */
export function quantityText(v: QuantityValues): string {
  const quantity = (v.quantity ?? '').trim();
  if (!quantity) return '';
  const head = [quantity, (v.unit ?? '').trim()].filter(Boolean).join(' ');
  const element = (v.quantityBasisElement ?? '').trim();
  switch (v.quantityBasis) {
    case 'contained_metal':
      return `${head} contained ${element || 'metal'}`;
    case 'wet_product':
      return `${head} wet product`;
    case 'dry_product':
      return `${head} dry product`;
    default:
      return head;
  }
}

/** "± 20% · seller's option", "± 20%"; empty without a tolerance. */
export function toleranceText(v: { tolerancePct?: string; toleranceOption?: string }): string {
  const pct = (v.tolerancePct ?? '').trim();
  if (!pct) return '';
  const holder = (v.toleranceOption ?? '').trim();
  return holder ? `± ${pct}% · ${holder}'s option` : `± ${pct}%`;
}

/** A limit of the contractual analysis: the number, or an em dash when there is none. */
export function limitText(limit: string | undefined): string {
  const value = (limit ?? '').trim();
  return value === '' ? '—' : value;
}

/** True when every value is blank. */
export function allEmpty(values: Record<string, string | undefined>): boolean {
  return Object.values(values).every((v) => (v ?? '').trim() === '');
}

const DASH = '—';

/** "18 Nov 2018 → 30 Apr 2019"; a missing end shows as a dash; empty without a start and an end. */
export function periodText(v: { startDate?: string; endDate?: string }): string {
  const start = (v.startDate ?? '').trim();
  const end = (v.endDate ?? '').trim();
  if (!start && !end) return '';
  return `${start ? formatDate(start) : DASH} → ${end ? formatDate(end) : DASH}`;
}

/** "15 Dec 2018 · expected December 2018"; "Expected December 2018" with no date; empty with neither. */
export function deliveryText(v: { deliveryDate?: string; expectedDeliveryMonth?: string }): string {
  const date = (v.deliveryDate ?? '').trim();
  const month = (v.expectedDeliveryMonth ?? '').trim();
  if (date && month) return `${formatDate(date)} · expected ${monthName(month)}`;
  if (date) return formatDate(date);
  return month ? `Expected ${monthName(month)}` : '';
}

/** "Expected January 2019"; empty without a month. */
export function shipmentText(v: { expectedShipmentMonth?: string }): string {
  const month = (v.expectedShipmentMonth ?? '').trim();
  return month ? `Expected ${monthName(month)}` : '';
}

/** "FOB Port of Prony Bay, New Caledonia (Incoterms 2020)"; empty without a rule. */
export function incotermLineText(v: {
  incoterm?: string;
  incotermPlace?: string;
  incotermVersion?: string;
}): string {
  return incotermText(v);
}

/** "New Caledonia (NC)"; the text as printed when it is not that country's name; empty with neither. */
export function originLineText(v: { originCountry?: string; originText?: string }): string {
  const code = (v.originCountry ?? '').trim();
  const printed = (v.originText ?? '').trim();
  const label = code ? countryLabel(code) : '';
  if (label && printed && !label.toLowerCase().startsWith(printed.toLowerCase()))
    return `${label} · printed “${printed}”`;
  return label || printed;
}

/** "90% of the commercial invoice"; empty without a percentage. */
export function provisionalText(v: { provisionalPct?: string }): string {
  const pct = (v.provisionalPct ?? '').trim();
  return pct ? `${pct}% of the commercial invoice` : '';
}

/** "5 days after the provisional invoice · 5 days after the final invoice"; only the days that are set. */
export function paymentText(v: {
  paymentDaysProvisional?: string;
  paymentDaysFinal?: string;
}): string {
  const days = (n: string) => `${n} ${n === '1' ? 'day' : 'days'}`;
  const parts: string[] = [];
  const provisional = (v.paymentDaysProvisional ?? '').trim();
  const final = (v.paymentDaysFinal ?? '').trim();
  if (provisional) parts.push(`${days(provisional)} after the provisional invoice`);
  if (final) parts.push(`${days(final)} after the final invoice`);
  return parts.join(' · ');
}
