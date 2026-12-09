/**
 * What the Call-offs and Deliveries lists work out in the browser (display only): the delivery rows
 * with vendor, NWW and status, and the search / filter / sort rules of both lists.
 */
import type { ContractSummary } from '../contracts/contracts';
import { add, amount } from '../units/decimal';
import { convert } from '../units/units';
import type { ListRules } from '../ui/list-view';
import type { CallOff, Delivery, Lot } from './deliveries';
import { trimmed } from './lots-view';

export interface DeliveryRow extends Delivery {
  /** Vendor (purchasing) or customer (sales) of the contract. */
  partnerName: string | null;
  /** NWW of the delivery's lots, in mt, exact. */
  nwwMt: string;
  lotCount: number;
  status: 'pending' | 'received';
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryRow['status'], string> = {
  pending: 'Lots pending',
  received: 'Received',
};

/** The deliveries with what their lots add up to: no lots yet means "Lots pending". */
export function deliveryRows(
  deliveries: Delivery[],
  lots: Lot[],
  contracts: Pick<ContractSummary, 'id' | 'partnerName'>[]
): DeliveryRow[] {
  return deliveries.map((d) => {
    const own = lots.filter((l) => l.deliveryId === d.id);
    let kg = amount('0');
    for (const l of own) kg = add(kg, amount(l.nwwKg));
    return {
      ...d,
      partnerName: contracts.find((c) => c.id === d.contractId)?.partnerName ?? null,
      nwwMt: trimmed(convert(kg, 'kg', 'mt')),
      lotCount: own.length,
      status: own.length === 0 ? 'pending' : 'received',
    };
  });
}

/** Total NWW of the rows in mt, as text. */
export function totalNwwMt(rows: Pick<DeliveryRow, 'nwwMt'>[]): string {
  let sum = amount('0');
  for (const r of rows) sum = add(sum, amount(r.nwwMt));
  return trimmed(sum);
}

export const callOffRules: ListRules<CallOff> = {
  searchText: (o) => [o.number, o.contractNumber],
  selects: { contract: (o) => o.contractId },
  dateOf: (o) => o.callOffDate,
  stampOf: (o) => o.systemDate,
};

export const deliveryRules: ListRules<DeliveryRow> = {
  searchText: (d) => [d.number, d.callOffNumber, d.contractNumber, d.partnerName],
  selects: {
    contract: (d) => d.contractId,
    callOff: (d) => d.callOffId,
    container: (d) => d.containerType,
    status: (d) => d.status,
  },
  dateOf: (d) => d.deliveryDate,
  stampOf: (d) => d.systemDate,
};
