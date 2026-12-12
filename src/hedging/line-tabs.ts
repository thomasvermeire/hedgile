/**
 * The contract's Pricing lines and Hedging lines tabs as the screen lays them out (browser-safe, pure).
 *
 * Pricing lines: one section per metal (per item when a contract has several), provisional line first,
 * final line second; metal, market, reference, Buy/Sell and Physical/Paper go in the section heading.
 * Hedging lines: one section per final pricing line (so per metal), its lines under two subtotals, Fixed
 * (KNOWN) and Not yet fixed, and a Total. Display only: quantities are rounded with the organisation's
 * quantity_display_decimals so that the shown lines add up to the shown subtotals and total (the last
 * line of a pricing line takes the remainder, `displayQuantities`); nothing here changes a stored figure.
 */
import { add, amount, div, roundTo, toDecimalString, type Amount } from '../units/decimal';
import { displayQuantities } from './display-quantity';
import { isActive, type MetalPricingLine } from './lines';
import { averagePrice } from './quote-price';
import type { HedgingLineRow } from './views';

/** Where a pricing line's price comes from, as the Price column says it. */
export type PriceSource = 'CALCULATED' | 'INDICATIVE' | 'LAST KNOWN' | 'NO PRICE';

/**
 * CALCULATED: every quote day of the QP has its own published price (status KNOWN). INDICATIVE: the QP is
 * an estimate (the event date is not confirmed), so the price can still move with the QP. LAST KNOWN: the
 * QP is known but some quote days use the latest earlier price. NO PRICE: nothing published yet.
 */
export function priceSource(
  line: Pick<MetalPricingLine, 'price' | 'priceStatus' | 'qpEstimated'>
): PriceSource {
  if (line.price === null || line.priceStatus === 'UNPRICED') return 'NO PRICE';
  if (line.priceStatus === 'KNOWN') return 'CALCULATED';
  return line.qpEstimated ? 'INDICATIVE' : 'LAST KNOWN';
}

/** The QP chip of a metal: estimated from the best-estimate event date, fixed by the contract, or confirmed. */
export type QpChip = 'Estimated QP' | 'QP fixed by contract' | 'QP confirmed';

export function qpChip(
  lines: readonly Pick<MetalPricingLine, 'qpEstimated' | 'qpRule' | 'kind'>[]
): QpChip {
  if (lines.some((l) => l.qpEstimated)) return 'Estimated QP';
  const final = lines.find((l) => l.kind === 'final') ?? lines[0];
  // A contract-fixed month (or a spot price) never moves; another rule hangs on a date that is confirmed.
  return final && (final.qpRule === 'fixed_month' || final.qpRule === 'spot')
    ? 'QP fixed by contract'
    : 'QP confirmed';
}

export interface PricingSection {
  key: string;
  itemId: string;
  metal: string;
  market: string;
  referenceName: string;
  side: MetalPricingLine['side'];
  lineKind: MetalPricingLine['lineKind'];
  chip: QpChip;
  /** Provisional line(s) first, final line(s) second. */
  lines: MetalPricingLine[];
}

const KIND_ORDER = { provisional: 0, final: 1 } as const;

/** Pricing lines grouped per item and metal, in the order the metals first appear. */
export function pricingSections(lines: readonly MetalPricingLine[]): PricingSection[] {
  const sections = new Map<string, MetalPricingLine[]>();
  for (const line of lines) {
    const key = `${line.itemId}|${line.metal}`;
    sections.set(key, [...(sections.get(key) ?? []), line]);
  }
  return [...sections.entries()].map(([key, group]) => {
    const ordered = group
      .map((line, i) => ({ line, i }))
      .sort((a, b) => KIND_ORDER[a.line.kind] - KIND_ORDER[b.line.kind] || a.i - b.i)
      .map(({ line }) => line);
    const head = ordered.find((l) => l.kind === 'final') ?? (ordered[0] as MetalPricingLine);
    const references = [...new Set(ordered.map((l) => l.referenceName))];
    return {
      key,
      itemId: head.itemId,
      metal: head.metal,
      market: [...new Set(ordered.map((l) => l.market))].join(' / '),
      referenceName: references.join(' / '),
      side: head.side,
      lineKind: head.lineKind,
      chip: qpChip(ordered),
      lines: ordered,
    };
  });
}

/** The number of distinct quote days of each pricing line's active hedging lines. */
export function quoteDaysOf(rows: readonly HedgingLineRow[]): Map<string, number> {
  const days = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!isActive(row)) continue;
    const set = days.get(row.pricingLineId) ?? new Set<string>();
    set.add(row.quoteDay);
    days.set(row.pricingLineId, set);
  }
  return new Map([...days.entries()].map(([id, set]) => [id, set.size]));
}

/** kg of contained metal per quote day, rounded half up to `decimals` (display only); null without days. */
export function kgPerQuoteDay(
  quantityKg: string | null,
  quoteDays: number,
  decimals: number
): string | null {
  if (quantityKg === null || quoteDays <= 0) return null;
  return toDecimalString(
    roundTo(div(amount(quantityKg), amount(String(quoteDays))), decimals),
    decimals
  );
}

/** Fixed = the line's price is KNOWN (its QP is confirmed and the price of its quote day is published). */
export type FixingGroup = 'fixed' | 'open';

export const FIXING_LABELS: Record<FixingGroup, string> = {
  fixed: 'Fixed',
  open: 'Not yet fixed',
};

export interface HedgingDetailRow {
  line: HedgingLineRow;
  /** Position of the line in its section (1-based, quote-day order). */
  n: number;
  /** The quantity as shown (plain decimal string with the display decimals). */
  shownKg: string;
}

export interface HedgingSubtotal {
  group: FixingGroup;
  rows: HedgingDetailRow[];
  /** Active lines (a reversed line and its reversal are listed, not counted). */
  count: number;
  /** The sum of the shown quantities of its rows, exactly. */
  kg: string;
  /** Plain average price of its active lines (USD/kg, unrounded); null when none or one has no price. */
  price: string | null;
}

export interface HedgingSection {
  pricingLineId: string;
  /** The final pricing line the hedging lines belong to, when the overview carries it. */
  pricingLine: MetalPricingLine | null;
  metal: string;
  market: string;
  referenceName: string;
  qpMonth: string | null;
  qpStart: string | null;
  qpEnd: string | null;
  quoteDays: number;
  chip: QpChip | null;
  fixed: HedgingSubtotal;
  open: HedgingSubtotal;
  total: { count: number; kg: string };
}

function subtotal(group: FixingGroup, rows: HedgingDetailRow[], decimals: number): HedgingSubtotal {
  const active = rows.filter((r) => isActive(r.line));
  const kg = rows.reduce<Amount>((acc, r) => add(acc, amount(r.shownKg)), amount('0'));
  return {
    group,
    rows,
    count: active.length,
    kg: toDecimalString(kg, decimals),
    price: active.length === 0 ? null : averagePrice(active.map((r) => r.line.price)),
  };
}

/**
 * The hedging lines of a contract per final pricing line, split into Fixed and Not yet fixed. A reversal
 * line goes with the line it reverses. Sections follow the order of `pricingLines`, then any other.
 */
export function hedgingSections(
  rows: readonly HedgingLineRow[],
  pricingLines: readonly MetalPricingLine[],
  decimals: number
): HedgingSection[] {
  const shown = displayQuantities(
    rows.map((l) => ({ quantityKg: l.quantityKg, group: l.pricingLineId })),
    decimals
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groupOf = (row: HedgingLineRow): FixingGroup => {
    const original =
      row.isReversal && row.reversesLineId ? byId.get(row.reversesLineId) : undefined;
    return (original ?? row).status === 'KNOWN' ? 'fixed' : 'open';
  };
  const perLine = new Map<string, HedgingDetailRow[]>();
  rows.forEach((line, i) => {
    const list = perLine.get(line.pricingLineId) ?? [];
    list.push({ line, n: list.length + 1, shownKg: shown.lines[i] ?? '0' });
    perLine.set(line.pricingLineId, list);
  });
  const order = [
    ...pricingLines.map((l) => l.id).filter((id) => perLine.has(id)),
    ...[...perLine.keys()].filter((id) => !pricingLines.some((l) => l.id === id)),
  ];
  const quoteDays = quoteDaysOf(rows);
  return order.map((id) => {
    const detail = perLine.get(id) ?? [];
    const first = (detail[0] as HedgingDetailRow).line;
    const pricingLine = pricingLines.find((l) => l.id === id) ?? null;
    const fixed = subtotal(
      'fixed',
      detail.filter((r) => groupOf(r.line) === 'fixed'),
      decimals
    );
    const open = subtotal(
      'open',
      detail.filter((r) => groupOf(r.line) === 'open'),
      decimals
    );
    return {
      pricingLineId: id,
      pricingLine,
      metal: first.metal,
      market: first.market,
      referenceName: first.referenceName,
      qpMonth: first.qpMonth,
      qpStart: first.qpStart,
      qpEnd: first.qpEnd,
      quoteDays: quoteDays.get(id) ?? 0,
      chip: pricingLine ? qpChip([pricingLine]) : null,
      fixed,
      open,
      total: {
        count: fixed.count + open.count,
        kg: toDecimalString(add(amount(fixed.kg), amount(open.kg)), decimals),
      },
    };
  });
}

/**
 * One column of the line tables. Every metal section of a tab renders the same `<colgroup>` from these
 * widths and the tables use `table-layout: fixed`, so a column starts at the same place in every section
 * whatever its content (a long QP rule wraps inside Type instead of widening it).
 */
export interface LineColumn {
  label: string;
  /** Width in px; the table's min-width is the sum (`columnsWidth`), wider cards share it out pro rata. */
  width: number;
  numeric?: boolean;
}

/** The Pricing lines tab's columns, shared by every metal section. */
export const PRICING_COLUMNS: readonly LineColumn[] = [
  { label: 'Line', width: 120 },
  { label: 'Type', width: 190 },
  { label: 'QP month', width: 84 },
  { label: 'Start', width: 100 },
  { label: 'End', width: 100 },
  { label: 'Contained metal (kg)', width: 136, numeric: true },
  { label: 'Price (USD/kg)', width: 128, numeric: true },
  { label: 'Dates', width: 176 },
  { label: 'Hedging lines', width: 150 },
];

/** The Hedging lines tab's columns, shared by every metal section. */
export const HEDGING_COLUMNS: readonly LineColumn[] = [
  { label: 'Status / #', width: 190 },
  { label: 'Lines', width: 70, numeric: true },
  { label: 'Quote date', width: 110 },
  { label: 'Buy/Sell', width: 90 },
  { label: 'Physical/Paper', width: 120 },
  { label: 'Quantity (kg)', width: 150, numeric: true },
  { label: 'Price (USD/kg)', width: 190, numeric: true },
];

/** The total width of a set of columns (px): the min-width of its tables in app.css. */
export function columnsWidth(columns: readonly LineColumn[]): number {
  return columns.reduce((sum, c) => sum + c.width, 0);
}

/** The address of a tab of the contract page (`?tab=`), with the element to scroll to. */
export function contractTabHref(tab: 'pricing' | 'hedging', anchor: string): string {
  return `?tab=${tab}#${anchor}`;
}

export const pricingRowAnchor = (pricingLineId: string) => `pricing-line-${pricingLineId}`;
export const hedgingSectionAnchor = (pricingLineId: string) => `hedging-lines-${pricingLineId}`;
