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
import {
  add,
  amount,
  div,
  equals,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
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
  lines: readonly Pick<
    MetalPricingLine,
    'qpEstimated' | 'qpRule' | 'kind' | 'qpStart' | 'qpFixed'
  >[]
): QpChip {
  if (lines.some((l) => l.qpEstimated)) return 'Estimated QP';
  const final = lines.find((l) => l.kind === 'final') ?? lines[0];
  // A contract-fixed month (fixed_month, or a month average of a stated month) or a spot price never moves.
  if (
    final &&
    (final.qpRule === 'fixed_month' || final.qpFixed === true || final.qpRule === 'spot')
  )
    return 'QP fixed by contract';
  // Another rule hangs on a date: confirmed only once every line's QP is resolved from it. A line the
  // engine has not resolved yet (no QP start) is never shown as confirmed.
  return lines.length > 0 && lines.every((l) => l.qpStart !== null)
    ? 'QP confirmed'
    : 'Estimated QP';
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
  /**
   * Position of the line in its section (1-based, in the order shown); null for a history line (a
   * reversed line or its reversal that net to 0), which is listed without a number.
   */
  n: number | null;
  /** The quantity as shown (plain decimal string with the display decimals). */
  shownKg: string;
  /** A reversed line or its reversal that net to 0 exactly: hidden until the person asks for them. */
  history: boolean;
}

export interface HedgingSubtotal {
  group: FixingGroup;
  /** Its rows in the order shown: history lines go right before the current line of their quote day. */
  rows: HedgingDetailRow[];
  /** Active lines (a reversed line and its reversal are listed, not counted). */
  count: number;
  /** The sum of the shown quantities of its rows, exactly (history pairs cancel out). */
  kg: string;
  /** Plain average price of its active lines (USD/kg, unrounded); null when none or one has no price. */
  price: string | null;
  /** The number of its history lines (`history` rows), hidden by default. */
  historyCount: number;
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

type HistoryCandidate = Pick<
  HedgingLineRow,
  'id' | 'isReversal' | 'reversesLineId' | 'reversed' | 'quantityKg'
>;

/**
 * The ids of the history pairs: a reversed line together with the reversal that reverses it, when their
 * stored quantities add up to exactly 0. Display only (the records stay and feed the daily hedging
 * report); a reversal or reversed line without such a partner is not history and is always shown.
 */
export function nettingHistoryIds(rows: readonly HistoryCandidate[]): Set<string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set<string>();
  for (const r of rows) {
    if (!r.isReversal || !r.reversesLineId) continue;
    const original = byId.get(r.reversesLineId);
    if (!original || !original.reversed || original.isReversal || ids.has(original.id)) continue;
    if (!equals(add(amount(original.quantityKg), amount(r.quantityKg)), amount('0'))) continue;
    ids.add(original.id);
    ids.add(r.id);
  }
  return ids;
}

/**
 * Puts each history row right before the first current row of the same quote day (original, then its
 * reversal, as written); a history row whose quote day has no current row in the list keeps its place.
 */
function historyBesideCurrent(rows: readonly HedgingDetailRow[]): HedgingDetailRow[] {
  const currentDays = new Set(rows.filter((r) => !r.history).map((r) => r.line.quoteDay));
  const waiting = new Map<string, HedgingDetailRow[]>();
  for (const r of rows) {
    if (r.history && currentDays.has(r.line.quoteDay)) {
      waiting.set(r.line.quoteDay, [...(waiting.get(r.line.quoteDay) ?? []), r]);
    }
  }
  const result: HedgingDetailRow[] = [];
  for (const r of rows) {
    if (r.history && currentDays.has(r.line.quoteDay)) continue;
    if (!r.history) {
      result.push(...(waiting.get(r.line.quoteDay) ?? []));
      waiting.delete(r.line.quoteDay);
    }
    result.push(r);
  }
  return result;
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
    historyCount: rows.filter((r) => r.history).length,
  };
}

/**
 * The hedging lines of a contract per final pricing line, split into Fixed and Not yet fixed. A reversal
 * line goes with the line it reverses. A reversed line and its reversal that net to 0 are history
 * (`nettingHistoryIds`): they keep their rows (shown on request, beside the current line of their quote
 * day) but take no part in the display rounding, so the last current line takes the remainder and a pair
 * shows +x and -x. Sections follow the order of `pricingLines`, then any other.
 */
export function hedgingSections(
  rows: readonly HedgingLineRow[],
  pricingLines: readonly MetalPricingLine[],
  decimals: number
): HedgingSection[] {
  const history = nettingHistoryIds(rows);
  const current = rows.filter((r) => !history.has(r.id));
  const shownCurrent = displayQuantities(
    current.map((l) => ({ quantityKg: l.quantityKg, group: l.pricingLineId })),
    decimals
  );
  const shownKg = new Map(current.map((r, i) => [r.id, shownCurrent.lines[i] ?? '0']));
  for (const r of rows) {
    if (history.has(r.id) && !r.isReversal) {
      shownKg.set(r.id, toDecimalString(roundTo(amount(r.quantityKg), decimals), decimals));
    }
  }
  for (const r of rows) {
    if (history.has(r.id) && r.isReversal && r.reversesLineId) {
      const original = shownKg.get(r.reversesLineId) ?? '0';
      shownKg.set(r.id, toDecimalString(sub(amount('0'), amount(original)), decimals));
    }
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groupOf = (row: HedgingLineRow): FixingGroup => {
    const original =
      row.isReversal && row.reversesLineId ? byId.get(row.reversesLineId) : undefined;
    return (original ?? row).status === 'KNOWN' ? 'fixed' : 'open';
  };
  const perLine = new Map<string, HedgingDetailRow[]>();
  for (const line of rows) {
    const list = perLine.get(line.pricingLineId) ?? [];
    list.push({
      line,
      n: null,
      shownKg: shownKg.get(line.id) ?? '0',
      history: history.has(line.id),
    });
    perLine.set(line.pricingLineId, list);
  }
  const order = [
    ...pricingLines.map((l) => l.id).filter((id) => perLine.has(id)),
    ...[...perLine.keys()].filter((id) => !pricingLines.some((l) => l.id === id)),
  ];
  const quoteDays = quoteDaysOf(rows);
  return order.map((id) => {
    const detail = perLine.get(id) ?? [];
    const first = (detail[0] as HedgingDetailRow).line;
    const pricingLine = pricingLines.find((l) => l.id === id) ?? null;
    const fixedRows = historyBesideCurrent(detail.filter((r) => groupOf(r.line) === 'fixed'));
    const openRows = historyBesideCurrent(detail.filter((r) => groupOf(r.line) === 'open'));
    let n = 0;
    for (const r of [...fixedRows, ...openRows]) if (!r.history) r.n = ++n;
    const fixed = subtotal('fixed', fixedRows, decimals);
    const open = subtotal('open', openRows, decimals);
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
