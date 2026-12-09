/** The search / filter / sort rules of the Contracts lists (browser-safe, display only). */
import type { ListRules } from '../ui/list-view';
import type { ContractListRow } from './contracts';

export const CONTRACT_STATUS_LABELS: Record<ContractListRow['status'], string> = {
  open: 'Open',
  closed: 'Closed',
};

/** Newest first by posting date; the date range filters the same date. */
export const contractRules: ListRules<ContractListRow> = {
  searchText: (c) => [
    c.number,
    c.externalNumber,
    c.counterpartyReference,
    c.partnerName,
    c.partnerNumber,
    ...c.materials.flatMap((m) => [m.code, m.name]),
  ],
  selects: {
    partner: (c) => c.partnerId,
    material: (c) => c.materials.map((m) => m.id),
    status: (c) => c.status,
  },
  dateOf: (c) => c.postingDate,
  stampOf: (c) => c.systemDate,
};
