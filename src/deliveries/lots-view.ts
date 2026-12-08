/**
 * What the Lots screens work out in the browser. Browser-safe and display only: the figures that are
 * stored (NDW, metal kg, provenance) are calculated by the server (deliveries.server.ts) from the same
 * rule, with the organisation's own conversion table and rounding.
 */
import {
  add,
  amount,
  calculate,
  div,
  mul,
  roundQuantity,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
import { convert, type Unit } from '../units/units';
import type { AssayStatus, CallOff, Delivery, Lot } from './deliveries';
import type { ContractWithItems } from './route';

/** An amount as text, 5 decimals at most, without trailing zeros (the way the server stores kg). */
export function trimmed(a: Amount, places = 5): string {
  return toDecimalString(roundQuantity(a), places)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
}

/** Text as an exact amount, or null while it is empty or not (yet) a number. */
export function parseAmount(text: string): Amount | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return amount(t);
}

export interface LiveFigures {
  /** NWW in kg, null while NWW is not a number. */
  nwwKg: Amount | null;
  /** NDW in kg: the override when there is one, else NWW x (1 - H2O % / 100); null when not known yet. */
  ndwKg: Amount | null;
}

/** The live NDW of the form: NWW x (1 - H2O % / 100) in kg, or the person's override. */
export function liveFigures(input: {
  nww: string;
  unit: Unit;
  h2oPct: string;
  /** The override text, or null when NDW is calculated. */
  ndwOverride: string | null;
}): LiveFigures {
  const nww = parseAmount(input.nww);
  const nwwKg = nww ? convert(nww, input.unit, 'kg') : null;
  if (input.ndwOverride !== null) {
    const given = parseAmount(input.ndwOverride);
    return { nwwKg, ndwKg: given ? convert(given, input.unit, 'kg') : null };
  }
  const h2o = parseAmount(input.h2oPct);
  if (!nwwKg || !h2o || h2o.num >= 100n * h2o.den) return { nwwKg, ndwKg: null };
  const ndwKg = calculate(
    ({ mul: m, div: d, sub: s }) => m(nwwKg, d(s(amount('100'), h2o), amount('100'))),
    (a) => a
  );
  return { nwwKg, ndwKg };
}

/** Contained metal in kg: NDW x percentage / 100; null while either is not known. */
export function containedKg(ndwKg: Amount | null, percentage: string): Amount | null {
  const pct = parseAmount(percentage);
  if (!ndwKg || !pct) return null;
  return calculate(
    ({ mul: m, div: d }) => m(ndwKg, d(pct, amount('100'))),
    (a) => a
  );
}

// ---- The list ----------------------------------------------------------------------------------

export interface LotFilters {
  search: string;
  deliveryId: string;
  storageLocationId: string;
  assay: '' | AssayStatus;
  /** ISO dates, empty for no limit; compared with the delivery date, inclusive. */
  from: string;
  to: string;
}

export const NO_FILTERS: LotFilters = {
  search: '',
  deliveryId: '',
  storageLocationId: '',
  assay: '',
  from: '',
  to: '',
};

export function filtersActive(f: LotFilters): boolean {
  return Object.values(f).some((v) => v !== '');
}

export const ASSAY_LABELS: Record<AssayStatus, string> = {
  final: 'Final',
  provisional: 'Provisional',
  awaiting: 'Awaiting assay',
};

/** The lots that match the search (lot, delivery, contract, storage) and the filters. */
export function filterLots(
  lots: Lot[],
  f: LotFilters,
  storageLabel: (id: string | null) => string
): Lot[] {
  const needle = f.search.trim().toLowerCase();
  return lots.filter((l) => {
    if (needle) {
      const haystack = [
        l.number,
        l.deliveryNumber,
        l.contractNumber,
        storageLabel(l.storageLocationId),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    if (f.deliveryId && l.deliveryId !== f.deliveryId) return false;
    if (f.storageLocationId && l.storageLocationId !== f.storageLocationId) return false;
    if (f.assay && l.assayStatus !== f.assay) return false;
    if (f.from && l.deliveryDate < f.from) return false;
    if (f.to && l.deliveryDate > f.to) return false;
    return true;
  });
}

/** The metals shown as columns: the most common elements across the lots (ties in order of appearance), at most `max`. */
export function metalColumns(lots: Lot[], max = 4): string[] {
  const counts = new Map<string, number>();
  for (const l of lots)
    for (const e of l.elements) counts.set(e.element, (counts.get(e.element) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([symbol]) => symbol);
}

export interface LotsSummary {
  count: number;
  nwwKg: string;
  ndwKg: string;
  /** NWW-weighted H2O %, 2 decimals; '—' for no lots. */
  h2oPct: string;
  /** The main metal: contained kg and how many of the lots carry a figure for it. */
  metal: { symbol: string; kg: string; assayed: number } | null;
}

/** Totals of the lots shown (exact sums, rounded only for display). */
export function summarise(lots: Lot[]): LotsSummary {
  let nww = amount('0');
  let ndw = amount('0');
  let wetWater = amount('0');
  for (const l of lots) {
    nww = add(nww, amount(l.nwwKg));
    ndw = add(ndw, amount(l.ndwKg));
    wetWater = add(wetWater, mul(amount(l.nwwKg), amount(l.h2oPct)));
  }
  const h2o = nww.num === 0n ? null : roundTo(div(wetWater, nww), 2);
  const [symbol] = metalColumns(lots, 1);
  let metal: LotsSummary['metal'] = null;
  if (symbol) {
    let kg = amount('0');
    let assayed = 0;
    for (const l of lots) {
      const e = l.elements.find((x) => x.element === symbol);
      if (e) {
        kg = add(kg, amount(e.kg));
        assayed += 1;
      }
    }
    metal = { symbol, kg: trimmed(kg), assayed };
  }
  return {
    count: lots.length,
    nwwKg: trimmed(nww),
    ndwKg: trimmed(ndw),
    h2oPct: h2o ? toDecimalString(h2o, 2) : '—',
    metal,
  };
}

// ---- The parent delivery -----------------------------------------------------------------------

export interface DeliveryContext {
  delivery: Delivery;
  callOff: CallOff | null;
  contract: ContractWithItems | null;
  /** Material code and name of the call-off's contract item. */
  material: string | null;
  /** What the call-off expects, in kg (null when it cannot be told). */
  expectedKg: Amount | null;
  /** NWW of the delivery's other lots, in kg, and how many there are. */
  otherKg: Amount;
  otherLots: number;
}

/**
 * The delivery a lot belongs to with its contract, call-off, vendor (or customer) and material, and
 * what its other lots already hold. Expected NWW is the call-off quantity in kg.
 */
export function deliveryContext(
  deliveryId: string,
  data: {
    deliveries: Delivery[];
    callOffs: CallOff[];
    contracts: ContractWithItems[];
    lots: Lot[];
  },
  excludeLotId?: string
): DeliveryContext | null {
  const delivery = data.deliveries.find((d) => d.id === deliveryId);
  if (!delivery) return null;
  const callOff = data.callOffs.find((o) => o.id === delivery.callOffId) ?? null;
  const contract = data.contracts.find((c) => c.id === delivery.contractId) ?? null;
  const item = contract?.items.find((i) => i.id === callOff?.itemId);
  const others = data.lots.filter((l) => l.deliveryId === deliveryId && l.id !== excludeLotId);
  return {
    delivery,
    callOff,
    contract,
    material: item ? `${item.materialName} (${item.materialCode})` : null,
    expectedKg: callOff ? convert(amount(callOff.quantity), callOff.unit, 'kg') : null,
    otherKg: others.reduce((sum, l) => add(sum, amount(l.nwwKg)), amount('0')),
    otherLots: others.length,
  };
}

/** What is still to receive: expected minus booked, never below zero. */
export function remainingKg(expected: Amount, booked: Amount): Amount {
  const left = sub(expected, booked);
  return left.num < 0n ? amount('0') : left;
}

/** An amount in kg as text, for a share bar (display only). */
export const toNumber = (a: Amount): number => Number(a.num) / Number(a.den);
