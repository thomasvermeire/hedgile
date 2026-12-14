/**
 * Value snapshots as the browser needs them too (data access: snapshots.server.ts).
 *
 * A snapshot is the value of a contract at one event, split into metal and non-metal, with the
 * inputs it was calculated from. The value is a pure function of those inputs (`snapshotValue`), so
 * the change between two snapshots can be attributed one driver at a time by substitution
 * (`attribute`): quantity (NWW), then quality (moisture, metal %, penalties), then market price,
 * then pricing conditions (payable %, charges, fixed costs, freight). Every step is an exact
 * decimal; only the values themselves are rounded (2 decimals, half up) and each bar is the
 * difference of two rounded values, so the bars add up exactly to the total change.
 */
import {
  add,
  amount,
  div,
  mul,
  roundValue,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
import {
  chargeAmount,
  chargeBasisText,
  type ChargeBasis,
  type ChargeDirection,
} from '../contracts/charges';
import { otherConditionsDeducted, type OtherConditionTerms } from '../contracts/other-conditions';

export const snapshotEvents = [
  'contracting',
  'goods_receipt',
  'quality_update',
  'provisional_invoice',
  'market_update',
  'final_invoice',
] as const;
export type SnapshotEvent = (typeof snapshotEvents)[number];

export const snapshotEventLabels: Record<SnapshotEvent, string> = {
  contracting: 'Contracting',
  goods_receipt: 'Goods receipt',
  quality_update: 'Quality update',
  provisional_invoice: 'Provisional invoice',
  market_update: 'Market update',
  final_invoice: 'Final invoice',
};

/** What caused the value at each event, for provenance. */
export const snapshotEventTriggers = {
  contracting: 'pricing_conditions',
  goods_receipt: 'quantity',
  quality_update: 'quality',
  provisional_invoice: 'pricing_conditions',
  market_update: 'market',
  final_invoice: 'pricing_conditions',
} as const satisfies Record<SnapshotEvent, string>;

export interface MetalInput {
  element: string;
  /** Assay in % of NDW (quality). */
  assayPct: string;
  /** Payable % (pricing conditions). */
  payablePct: string;
  /** USD per kg of metal (market price). */
  priceKg: string;
}

export interface ChargeInput {
  code: string;
  /** The unit cost per unit of the basis, a positive number. */
  amountPerWmt: string;
  /** Snapshots stored before charge bases existed have none: per WMT. */
  unitBasis?: ChargeBasis | undefined;
  /** Snapshots stored before charge directions existed have none: deducted. */
  direction?: ChargeDirection | undefined;
  element?: string | null | undefined;
}

/** Everything the value of a contract at an event is calculated from. All decimals as text. */
export interface SnapshotInputs {
  /** Wet weight in kg (quantity). */
  nwwKg: string;
  /** Moisture in % of NWW (quality). */
  h2oPct: string;
  /**
   * Impurity penalties in the contract currency (quality): the applied amount of the penalty engine
   * (final where a final analysis exists, else provisional), 0 for a contract without a schedule and for
   * invoice events (an invoice carries no penalties yet).
   */
  penalties: string;
  metals: MetalInput[];
  /** Charges per WMT, fixed costs and freight (pricing conditions). */
  charges: ChargeInput[];
  fixedCosts: string;
  freightReimbursement: string;
  /**
   * Other pricing conditions: lump sums for the whole contract, deducted or added like fixed costs and
   * freight. Snapshots stored before they existed have none.
   */
  otherConditions?: OtherConditionTerms[] | undefined;
  /** Where the figures come from, in words (e.g. "lots", "FA analysis", "invoice PI000001"). */
  sources: { quantity: string; quality: string; price: string };
}

export interface SnapshotValue {
  metalValue: string;
  nonMetalValue: string;
  totalValue: string;
}

/** A stored snapshot. */
export interface Snapshot extends SnapshotValue {
  id: string;
  contractId: string;
  event: SnapshotEvent;
  /** The event itself, e.g. "Provisional invoice PI000001". */
  label: string;
  objectType: string;
  objectId: string;
  /** The posting date of the event. */
  eventDate: string;
  currency: string;
  inputs: SnapshotInputs;
  systemDate: string;
  postingDate: string;
}

const HUNDRED = amount('100');
const ZERO = amount('0');

const text = (a: Amount, places: number): string => toDecimalString(a, places);
/** Plain decimal text without trailing zeros. */
export function plain(a: Amount, places = 5): string {
  const t = toDecimalString(a, places);
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t;
}

interface Exact {
  metal: Amount;
  nonMetal: Amount;
}

/**
 * The exact (unrounded) metal and non-metal value of a set of inputs.
 *   NDW        = NWW × (1 − moisture % / 100)
 *   metal      = Σ NDW × assay % × payable % × price per kg
 *   non-metal  = − Σ charges (unit cost × NWW or NDW in tons, or payable lb, per basis) − fixed costs
 *                ∓ other pricing conditions (deducted −, added +) + freight − penalties
 */
export function exactValue(inputs: SnapshotInputs): Exact {
  const nww = amount(inputs.nwwKg);
  const ndw = mul(nww, sub(amount('1'), div(amount(inputs.h2oPct), HUNDRED)));
  let metal = ZERO;
  const payableKg = new Map<string, Amount>();
  for (const m of inputs.metals) {
    const contained = div(mul(ndw, amount(m.assayPct)), HUNDRED);
    const payable = div(mul(contained, amount(m.payablePct)), HUNDRED);
    payableKg.set(m.element, payable);
    metal = add(metal, mul(payable, amount(m.priceKg)));
  }
  let nonMetal = ZERO;
  for (const c of inputs.charges) {
    // The same charge calculation as the invoices (contracts/charges.ts); a metal that is not
    // valued has no payable quantity, so a per-lb charge on it is 0.
    const value = chargeAmount(c, {
      nwwKg: nww,
      ndwKg: ndw,
      payableKg: (element) => payableKg.get(element) ?? ZERO,
    });
    nonMetal = sub(nonMetal, value ?? ZERO);
  }
  nonMetal = sub(nonMetal, amount(inputs.fixedCosts));
  nonMetal = sub(nonMetal, otherConditionsDeducted(inputs.otherConditions));
  nonMetal = add(nonMetal, amount(inputs.freightReimbursement));
  nonMetal = sub(nonMetal, amount(inputs.penalties));
  return { metal, nonMetal };
}

function rounded({ metal, nonMetal }: Exact): { metal: Amount; nonMetal: Amount } {
  return { metal: roundValue(metal), nonMetal: roundValue(nonMetal) };
}

/** The stored value of a snapshot: each part rounded once, the total their sum. */
export function snapshotValue(inputs: SnapshotInputs): SnapshotValue {
  const r = rounded(exactValue(inputs));
  return {
    metalValue: text(r.metal, 2),
    nonMetalValue: text(r.nonMetal, 2),
    totalValue: text(add(r.metal, r.nonMetal), 2),
  };
}

export const drivers = ['quantity', 'quality', 'market', 'conditions'] as const;
export type Driver = (typeof drivers)[number];

export const driverLabels: Record<Driver, string> = {
  quantity: 'Quantity (NWW)',
  quality: 'Quality',
  market: 'Market price',
  conditions: 'Pricing conditions',
};

/** What each driver covers, for the page. */
export const driverDescriptions: Record<Driver, string> = {
  quantity: 'Wet weight (NWW); charges follow the weight, or the payable metal',
  quality: 'Moisture, metal % (assay) and penalties',
  market: 'Metal prices (USD per kg)',
  conditions: 'Payable %, charges, fixed costs, other pricing conditions and freight reimbursement',
};

export interface BarInput {
  name: string;
  from: string;
  to: string;
  unit?: string;
}

export interface Bar {
  driver: Driver;
  label: string;
  /** The change this driver caused, split in metal and non-metal; sums are exact. */
  metal: string;
  nonMetal: string;
  total: string;
  /** The inputs behind the bar (what changed from the start to the end event, and what did not). */
  inputs: BarInput[];
}

export interface Attribution {
  from: SnapshotValue;
  to: SnapshotValue;
  bars: Bar[];
  /** To value minus from value. Equals the sum of the bars. */
  totalChange: string;
}

const find = <T extends { element: string }>(list: T[], element: string): T | undefined =>
  list.find((m) => m.element === element);

/** The inputs after the first `step` drivers have moved from `from` to `to` (0 = from, 4 = to). */
function mix(from: SnapshotInputs, to: SnapshotInputs, step: number): SnapshotInputs {
  const pick = <T>(driverIndex: number, a: T, b: T): T => (step > driverIndex ? b : a);
  const elements = [
    ...to.metals.map((m) => m.element),
    ...from.metals.map((m) => m.element).filter((e) => !find(to.metals, e)),
  ];
  const metals: MetalInput[] = elements.map((element) => {
    const a = find(from.metals, element);
    const b = find(to.metals, element);
    return {
      element,
      assayPct: pick(1, a?.assayPct ?? '0', b?.assayPct ?? '0'),
      priceKg: pick(2, a?.priceKg ?? '0', b?.priceKg ?? '0'),
      payablePct: pick(3, a?.payablePct ?? '0', b?.payablePct ?? '0'),
    };
  });
  const codes = [
    ...to.charges.map((c) => c.code),
    ...from.charges.map((c) => c.code).filter((code) => !to.charges.some((c) => c.code === code)),
  ];
  const charges = codes.map((code) => {
    const a = from.charges.find((c) => c.code === code);
    const b = to.charges.find((c) => c.code === code);
    // The basis and the direction follow the conditions step with the cost.
    const basis = pick(3, a ?? b, b ?? a);
    return {
      code,
      amountPerWmt: pick(3, a?.amountPerWmt ?? '0', b?.amountPerWmt ?? '0'),
      unitBasis: basis?.unitBasis,
      direction: basis?.direction,
      element: basis?.element,
    };
  });
  return {
    nwwKg: pick(0, from.nwwKg, to.nwwKg),
    h2oPct: pick(1, from.h2oPct, to.h2oPct),
    penalties: pick(1, from.penalties, to.penalties),
    metals,
    charges,
    fixedCosts: pick(3, from.fixedCosts, to.fixedCosts),
    freightReimbursement: pick(3, from.freightReimbursement, to.freightReimbursement),
    otherConditions: pick(3, from.otherConditions ?? [], to.otherConditions ?? []),
    sources: to.sources,
  };
}

/** An other pricing condition as it acts on the value: "−500" deducted, "+200" added. */
const signedOther = (c: OtherConditionTerms): string =>
  `${c.direction === 'add' ? '+' : '−'}${c.amount}`;

/** The other pricing conditions of the two events, matched by description. */
function otherConditionBarInputs(
  from: OtherConditionTerms[],
  to: OtherConditionTerms[]
): BarInput[] {
  const names = [
    ...to.map((c) => c.description),
    ...from.map((c) => c.description).filter((d) => !to.some((c) => c.description === d)),
  ];
  return names.map((name) => {
    const a = from.find((c) => c.description === name);
    const b = to.find((c) => c.description === name);
    return { name, from: a ? signedOther(a) : '–', to: b ? signedOther(b) : '–' };
  });
}

function barInputs(driver: Driver, from: SnapshotInputs, to: SnapshotInputs): BarInput[] {
  const elements = [
    ...to.metals.map((m) => m.element),
    ...from.metals.map((m) => m.element).filter((e) => !find(to.metals, e)),
  ];
  const metalInputs = (name: string, key: 'assayPct' | 'priceKg' | 'payablePct', unit: string) =>
    elements.map((element) => ({
      name: `${element} ${name}`,
      from: find(from.metals, element)?.[key] ?? '–',
      to: find(to.metals, element)?.[key] ?? '–',
      unit,
    }));
  switch (driver) {
    case 'quantity':
      return [{ name: 'NWW', from: from.nwwKg, to: to.nwwKg, unit: 'kg' }];
    case 'quality':
      return [
        { name: 'Moisture', from: from.h2oPct, to: to.h2oPct, unit: '% of NWW' },
        ...metalInputs('assay', 'assayPct', '% of NDW'),
        { name: 'Penalties', from: from.penalties, to: to.penalties },
      ];
    case 'market':
      return metalInputs('price', 'priceKg', 'USD per kg');
    case 'conditions': {
      const codes = [
        ...to.charges.map((c) => c.code),
        ...from.charges
          .map((c) => c.code)
          .filter((code) => !to.charges.some((c) => c.code === code)),
      ];
      return [
        ...metalInputs('payable', 'payablePct', '%'),
        ...codes.map((code) => ({
          name: `${code} ${chargeBasisText(to.charges.find((c) => c.code === code) ?? from.charges.find((c) => c.code === code) ?? {})}`,
          from: from.charges.find((c) => c.code === code)?.amountPerWmt ?? '–',
          to: to.charges.find((c) => c.code === code)?.amountPerWmt ?? '–',
        })),
        { name: 'Fixed costs', from: from.fixedCosts, to: to.fixedCosts },
        {
          name: 'Freight reimbursement',
          from: from.freightReimbursement,
          to: to.freightReimbursement,
        },
        ...otherConditionBarInputs(from.otherConditions ?? [], to.otherConditions ?? []),
      ];
    }
  }
}

/**
 * Attribute the change from one set of inputs to another, one driver at a time in the fixed order
 * quantity, quality, market price, pricing conditions. Each step moves only its own driver to the
 * end value and keeps the others at the start value (substitution), so the last driver absorbs
 * nothing. A bar is the difference of two rounded values, so the bars add up exactly to
 * the end value minus the start value, as stored.
 */
export function attribute(from: SnapshotInputs, to: SnapshotInputs): Attribution {
  const steps = [0, 1, 2, 3, 4].map((n) => rounded(exactValue(mix(from, to, n))));
  const first = steps[0] as { metal: Amount; nonMetal: Amount };
  const last = steps[4] as { metal: Amount; nonMetal: Amount };
  const bars = drivers.map((driver, i): Bar => {
    const before = steps[i] as { metal: Amount; nonMetal: Amount };
    const after = steps[i + 1] as { metal: Amount; nonMetal: Amount };
    const metal = sub(after.metal, before.metal);
    const nonMetal = sub(after.nonMetal, before.nonMetal);
    return {
      driver,
      label: driverLabels[driver],
      metal: text(metal, 2),
      nonMetal: text(nonMetal, 2),
      total: text(add(metal, nonMetal), 2),
      inputs: barInputs(driver, from, to),
    };
  });
  return {
    from: snapshotValue(from),
    to: snapshotValue(to),
    bars,
    totalChange: text(sub(add(last.metal, last.nonMetal), add(first.metal, first.nonMetal)), 2),
  };
}

/** The exact sum of the bars' totals (what must equal `totalChange`). */
export function sumBars(bars: Bar[]): string {
  return text(
    bars.reduce((sum, b) => add(sum, amount(b.total)), ZERO),
    2
  );
}

export interface WaterfallChoice {
  /** Snapshot ids; null when the choice is not valid. */
  startId: string;
  endId: string;
}

/** Why a start/end choice is refused, or null when it is fine. */
export function waterfallChoiceError(
  snapshots: Pick<Snapshot, 'id' | 'event'>[],
  startId: string,
  endId: string
): string | null {
  const start = snapshots.findIndex((s) => s.id === startId);
  const end = snapshots.findIndex((s) => s.id === endId);
  if (start < 0) return 'Choose a start event of this contract';
  if (end < 0) return 'Choose an end event of this contract';
  if (snapshots[start]?.event === 'final_invoice') {
    return 'The start event cannot be the final invoice';
  }
  if (end <= start) return 'The end event must come after the start event';
  return null;
}

/**
 * The default choice: the first Contracting snapshot to the last Final invoice snapshot (else the
 * newest snapshot). Null when there is nothing to compare yet.
 */
export function defaultWaterfallChoice(
  snapshots: Pick<Snapshot, 'id' | 'event'>[]
): WaterfallChoice | null {
  const start = snapshots.find((s) => s.event === 'contracting') ?? snapshots[0];
  const finals = snapshots.filter((s) => s.event === 'final_invoice');
  const end = finals[finals.length - 1] ?? snapshots[snapshots.length - 1];
  if (!start || !end) return null;
  return waterfallChoiceError(snapshots, start.id, end.id) === null
    ? { startId: start.id, endId: end.id }
    : null;
}

/** The two snapshots a waterfall compares and the attribution between them. */
export interface Waterfall {
  contractId: string;
  events: Snapshot[];
  start: Snapshot;
  end: Snapshot;
  attribution: Attribution;
}

/** The ids and labels of the events the page offers. */
export function eventOptions(snapshots: Snapshot[]): { id: string; label: string }[] {
  return snapshots.map((s) => ({ id: s.id, label: `${s.label} (${s.eventDate})` }));
}
