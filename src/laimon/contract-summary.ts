import { formatDate, formatNumber } from '../ui/format';
import type { SummaryItem } from '../ui/RecordPage';

/**
 * The summary card of a contract page (browser-safe, pure): the same five figures for a draft in
 * review mode and for a saved contract, worked out from the form values as they stand.
 */
export function contractSummary(v: {
  role: 'Vendor' | 'Customer';
  partnerName: string | null;
  startDate: string;
  endDate: string;
  materialName: string | null;
  quantity: string;
  unit: string;
  currency: string;
  provisionalPct: string;
  /** "After save", "Not valued yet" or the value with its currency. */
  value: string;
}): SummaryItem[] {
  const quantity = v.quantity.trim();
  return [
    { label: v.role, value: v.partnerName ?? 'Not chosen yet' },
    {
      label: 'Period',
      value:
        v.startDate && v.endDate
          ? `${formatDate(v.startDate)} – ${formatDate(v.endDate)}`
          : 'Not set yet',
    },
    {
      label: 'Material · quantity',
      value: v.materialName
        ? `${v.materialName}${quantity ? ` · ${formatNumber(quantity)} ${v.unit}` : ''}`
        : 'Not chosen yet',
    },
    { label: 'Currency · provisional', value: `${v.currency} · ${v.provisionalPct || '0'} %` },
    { label: 'Contract value', value: v.value },
  ];
}
