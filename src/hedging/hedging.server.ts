/**
 * Metal hedging lines: generation from the contracts' pricing lines, reads and price refresh.
 *
 * The contracts module keeps one `pricing_lines` row per pricing condition of a contract item. The engine
 * completes it (QP start and end, contained metal, backtrading flag) and splits it into hedging lines,
 * one per quote day of the reference's calendar (and per lot). Entry points:
 *   generatePricingLines(tenant, inputs)   FINAL QPs create/refresh the hedging lines, provisional QPs are
 *                                          priced for the provisional invoice and never stored
 *   syncHedgingLines(tenant, contractId)   (contract-sync.server.ts) builds those inputs from a saved contract
 *   hedgingLinesFor(tenant, pricingLineId), listMetalPricingLines(tenant, filter)
 *   refreshPrices(tenant, pricingLineId)   LAST KNOWN lines become KNOWN as prices arrive
 *   changeHedgingLine(tenant, lineId, ...) (change.server.ts) reversal line plus new line
 * Every figure gets provenance and every write an audit row, in the same `db.batch` as the write.
 * Business rules only: no Hono, no React.
 */
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { calendarsByReference, type ReferenceCalendar } from '../calendars/calendars.server.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema, today as todayDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { contractQpMonth, type QpEvent } from '../contracts/contracts.js';
import { add, amount, mul, sub, toDecimalString } from '../units/decimal.js';
import { isBacktrading } from './backtrading.js';
import {
  PROVISIONAL_QP,
  pricingInput,
  type ParsedPricingInput,
  type PricingInput,
} from './input.js';
import {
  isActive,
  viewPricingLine,
  type HedgingLine,
  type MetalPricingLine,
  type MetalPricingLineRow,
} from './lines.js';
import { planHedgingLines, pricingLinePrice, type PlannedHedgingLine } from './plan.js';
import {
  priceProvisionalQp,
  priceResolvedQp,
  type ProvisionalPrice,
} from './provisional.server.js';
import { resolveQp, type QpParams, type QpRule, type ResolvedQp } from './qp.js';
import { PRICE_STATUS_LABELS, withEstimate, type QuotePrice } from './quote-price.js';
import { priceQuoteDays, quoteDaysOf } from './quotes.server.js';

export { UnknownReferenceError, NoQuoteDaysError } from './quotes.server.js';

export class PricingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingInputError';
  }
}

export class PricingLineNotFoundError extends Error {
  constructor(id: string) {
    super(`Pricing line ${id} not found`);
    this.name = 'PricingLineNotFoundError';
  }
}

export interface GenerationOptions {
  /** Today (UTC, ISO) for the posting date check; defaults to the clock. */
  today?: string;
  /** The organisation's test mode when the caller already read it (saves a database call per line). */
  testMode?: boolean;
  /**
   * False: do not read the pricing lines back after the write (`pricingLines` comes back empty). The contract
   * sync does not use them, and every read is a subrequest of the Worker, which has a limit per request.
   */
  readBack?: boolean;
  /**
   * When given, a line that cannot be planned or written is reported here and skipped instead of failing
   * the call: the other lines are still written. They are written in one batch (one database call); only
   * when that batch fails is each line written on its own.
   */
  onLineError?: (pricingLineId: string, error: unknown) => void;
  /**
   * Plan only: the pricing lines are not read from the database but given here, because they are written in
   * the same atomic batch as their hedging lines (a contract confirmed from a draft); they have no hedging
   * lines yet. Nothing is written: the statements come back in `statements` for the caller's batch.
   */
  planOnly?: { rows: ReadonlyMap<string, PricingRow> };
}

/** A provisional QP priced for the provisional invoice, with the pricing line it belongs to. */
export interface ProvisionalQpPrice extends ProvisionalPrice {
  pricingLineId: string;
  contractId: string;
  itemId: string;
  metal: string;
}

export interface GenerationResult {
  /** The pricing lines with final QPs, as they are now (hedging lines created or kept), in input order. */
  pricingLines: MetalPricingLine[];
  /** The provisional QPs, priced and not stored: no hedging line, no exposure. */
  provisional: ProvisionalQpPrice[];
  /** With `planOnly`: the writes of every line that could be planned, for the caller's batch. */
  statements?: Statement[];
}

// --- reads ------------------------------------------------------------------------------------

const pricingSelect = `SELECT l.id, l.contract_id AS "contractId", l.item_id AS "itemId",
    CASE c.direction WHEN 'purchase' THEN 'buy' ELSE 'sell' END AS side,
    l.line_kind AS "lineKind", l.metal, l.metal_reference_id AS "referenceId", r.source AS market,
    r.name AS "referenceName", CASE WHEN l.qp_rule = 'spot' THEN 'spot' ELSE 'avg' END AS "qpType",
    l.kind, l.qp_estimated AS "qpEstimated", l.qp_event AS "qpEvent",
    l.qp_rule AS "qpRule", substr(l.qp_start, 1, 7) AS "qpMonth", l.qp_start AS "qpStart",
    (l.qp_rule = 'fixed_month' OR (l.qp_rule = 'month_average' AND l.qp_event IS NULL
      AND l.qp_month IS NOT NULL)) AS "qpFixed",
    l.qp_end AS "qpEnd", l.quantity_kg::text AS "quantityKg", trim_scale(l.payable_pct)::text AS "payablePct",
    c.currency, l.backtrading, l.system_date AS "systemDate", l.posting_date AS "postingDate"
  FROM pricing_lines l
  JOIN contracts c ON c.id = l.contract_id AND c.organisation_id = l.organisation_id
  JOIN metal_references r ON r.id = l.metal_reference_id AND r.organisation_id = l.organisation_id`;

const hedgingSelect = `SELECT h.id, h.pricing_line_id AS "pricingLineId", h.lot_id AS "lotId",
    h.quote_day AS "quoteDay", h.quantity_kg::text AS "quantityKg", h.price::text AS price,
    h.price_status AS status, h.price_date AS "priceDate", h.is_reversal AS "isReversal",
    h.reverses_line_id AS "reversesLineId", h.backtrading, h.system_date AS "systemDate",
    h.posting_date AS "postingDate",
    EXISTS (SELECT 1 FROM metal_hedging_lines r
             WHERE r.organisation_id = h.organisation_id AND r.reverses_line_id = h.id) AS reversed
  FROM metal_hedging_lines h`;

/** One hedging line (any pricing line of this organisation), or null. */
export async function getHedgingLine(tenant: Tenant, id: string): Promise<HedgingLine | null> {
  return tenant.db.first<HedgingLine>(
    `${hedgingSelect} WHERE h.organisation_id = $1 AND h.id = $2`,
    [tenant.organisationId, id]
  );
}

/** The hedging lines of a pricing line: originals, reversals and replacements, by quote day then write order. */
export async function hedgingLinesFor(
  tenant: Tenant,
  pricingLineId: string
): Promise<HedgingLine[]> {
  return tenant.db.query<HedgingLine>(
    `${hedgingSelect} WHERE h.organisation_id = $1 AND h.pricing_line_id = $2
     ORDER BY h.quote_day, h.seq`,
    [tenant.organisationId, pricingLineId]
  );
}

async function withPrices(
  tenant: Tenant,
  rows: MetalPricingLineRow[]
): Promise<MetalPricingLine[]> {
  const result: MetalPricingLine[] = [];
  for (const row of rows) {
    const view = viewPricingLine(row, await hedgingLinesFor(tenant, row.id));
    // A provisional line has no hedging lines: its price is the average of its own QP, read now. It has
    // no Fixed / Not Yet Fixed status either (that belongs to hedging lines), the status stays UNPRICED
    // only when nothing is published.
    if (row.kind === 'provisional' && row.qpStart && row.qpEnd) {
      const priced = await priceResolvedQp(tenant, row.referenceId, {
        type: row.qpType,
        month: row.qpStart.slice(0, 7),
        start: row.qpStart,
        end: row.qpEnd,
      }).catch(() => ({ price: null, status: 'UNPRICED' as const }));
      result.push({ ...view, price: priced.price, priceStatus: priced.status });
    } else result.push(view);
  }
  return result;
}

export async function getMetalPricingLine(
  tenant: Tenant,
  id: string
): Promise<MetalPricingLine | null> {
  const row = await tenant.db.first<MetalPricingLineRow>(
    `${pricingSelect} WHERE l.organisation_id = $1 AND l.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? ((await withPrices(tenant, [row]))[0] ?? null) : null;
}

/** The pricing lines of an organisation (with their hedging price), optionally of one contract or item. */
export async function listMetalPricingLines(
  tenant: Tenant,
  filter: { contractId?: string; itemId?: string; kind?: 'final' | 'provisional' } = {}
): Promise<MetalPricingLine[]> {
  const conditions = ['l.organisation_id = $1'];
  const params: unknown[] = [tenant.organisationId];
  for (const [column, value] of [
    ['contract_id', filter.contractId],
    ['item_id', filter.itemId],
    ['kind', filter.kind],
  ] as const) {
    if (value !== undefined) {
      params.push(value);
      conditions.push(`l.${column} = $${params.length}`);
    }
  }
  const rows = await tenant.db.query<MetalPricingLineRow>(
    `${pricingSelect} WHERE ${conditions.join(' AND ')} ORDER BY c.number, l.item_id, r.name`,
    params
  );
  return withPrices(tenant, rows);
}

// --- writes -----------------------------------------------------------------------------------

const usdPerKg = (price: string): string => `${toDecimalString(amount(price), 6)} USD/kg`;
const kg = (quantity: string): string => `${quantity} kg`;

/** A stored pricing line as the engine reads it (`planOnly` takes rows not written yet). */
export interface PricingRow {
  id: string;
  contractId: string;
  itemId: string;
  metal: string;
  referenceId: string;
  referenceName: string;
  market: string;
  qpRule: QpRule;
  qpN: number | null;
  qpOffset: number | null;
  qpMonth: string | null;
  qpEvent: QpEvent | null;
  postingDate: string;
  kind: 'final' | 'provisional';
  qpEstimated: boolean;
  qpStart: string | null;
  qpEnd: string | null;
  quantityKg: string | null;
}

const pricingRowSelect = `SELECT l.id, l.contract_id AS "contractId", l.item_id AS "itemId", l.metal,
            l.metal_reference_id AS "referenceId", r.name AS "referenceName", r.source AS market,
            l.qp_rule AS "qpRule", l.qp_n AS "qpN", l.qp_offset AS "qpOffset", l.qp_month AS "qpMonth",
            l.qp_event AS "qpEvent", l.posting_date AS "postingDate", l.kind, l.qp_estimated AS "qpEstimated",
            l.qp_start AS "qpStart", l.qp_end AS "qpEnd", trim_scale(l.quantity_kg)::text AS "quantityKg"
       FROM pricing_lines l
       JOIN metal_references r ON r.id = l.metal_reference_id AND r.organisation_id = l.organisation_id`;

/** The pricing rows of these ids (of this organisation) in one query, by id. */
async function pricingRows(
  tenant: Tenant,
  ids: readonly string[]
): Promise<Map<string, PricingRow>> {
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string'))];
  if (wanted.length === 0) return new Map();
  const rows = await tenant.db.query<PricingRow>(
    `${pricingRowSelect} WHERE l.organisation_id = $1 AND l.id = ANY($2::text[])`,
    [tenant.organisationId, wanted]
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * The QP terms of the pricing line itself (what the contract says) for an event date. Only a month the
 * contract names is passed on (`contractQpMonth`): a month average of a stated month is then that calendar
 * month, as fixed_month; an event line's month comes from the event date.
 */
function ownQp(row: PricingRow, eventDate: string): { rule: QpRule; params: QpParams } {
  const month = contractQpMonth(row);
  return {
    rule: row.qpRule,
    params: {
      eventDate,
      ...(row.qpN !== null ? { n: row.qpN } : {}),
      ...(row.qpOffset !== null ? { offset: row.qpOffset } : {}),
      ...(month !== null ? { month } : {}),
    },
  };
}

interface Part {
  lotId: string | null;
  quantityKg: string;
  /** The date of the lot's delivery when its QP follows it; none for the rest and for fixed QPs. */
  eventDate?: string;
  /** `eventDate` only estimates the event (a delivery date standing in for an unrecorded title transfer). */
  eventEstimated?: boolean;
  deliveryId?: string;
}

/**
 * The quantity per lot, per delivery that only has declared figures (no lot id), and what neither holds
 * (yet) without a lot: lines are kept per lot.
 */
function partsOf(input: ParsedPricingInput): Part[] {
  const total = amount(input.quantityKgMetal);
  const lots = input.lots ?? [];
  const declared = input.declared ?? [];
  if (lots.length === 0 && declared.length === 0) {
    return [{ lotId: null, quantityKg: toDecimalString(total, 5) }];
  }
  const parts: Part[] = [
    ...lots.map((l) => ({ ...l, lotId: l.lotId as string | null })),
    ...declared.map((d) => ({ ...d, lotId: null })),
  ].map((l) => ({
    lotId: l.lotId,
    quantityKg: toDecimalString(amount(l.quantityKgMetal), 5),
    ...(l.eventDate ? { eventDate: l.eventDate } : {}),
    ...(l.eventDate && l.eventEstimated ? { eventEstimated: true } : {}),
    ...(l.deliveryId ? { deliveryId: l.deliveryId } : {}),
  }));
  const inLots = [...lots, ...declared].reduce(
    (sum, l) => add(sum, amount(l.quantityKgMetal)),
    amount('0')
  );
  const rest = sub(total, inLots);
  if (rest.num < 0n) throw new PricingInputError('The lots hold more metal than the pricing line');
  if (rest.num > 0n) parts.push({ lotId: null, quantityKg: toDecimalString(rest, 5) });
  return parts;
}

/**
 * Parts without a lot (the declared deliveries and the rest) that count from the same event date with
 * the same estimate flag become one part: their lines would otherwise sit side by side on the same quote
 * days with no lot to tell them apart. Without declared deliveries there is at most one such part, so
 * nothing changes for contracts without them.
 */
function mergeUnlotted(parts: Part[], dateOf: (p: Part) => string): Part[] {
  const out: Part[] = [];
  const byKey = new Map<string, number>();
  for (const part of parts) {
    if (part.lotId !== null) {
      out.push(part);
      continue;
    }
    const key = `${dateOf(part)}|${part.eventDate === undefined ? 'contract' : 'own'}|${part.eventEstimated === true}`;
    const at = byKey.get(key);
    if (at === undefined) {
      byKey.set(key, out.length);
      out.push(part);
      continue;
    }
    const prev = out[at] as Part;
    const { deliveryId: _drop, ...rest } = prev;
    out[at] = {
      ...(prev.deliveryId && prev.deliveryId === part.deliveryId ? prev : rest),
      quantityKg: toDecimalString(add(amount(prev.quantityKg), amount(part.quantityKg)), 5),
    };
  }
  return out;
}

export interface PlannedLine extends PlannedHedgingLine {
  lotId: string | null;
}

const signature = (
  lines: ReadonlyArray<{ lotId: string | null; quoteDay: string; quantityKg: string }>
) =>
  lines
    .map((l) => `${l.lotId ?? ''}|${l.quoteDay}|${toDecimalString(amount(l.quantityKg), 5)}`)
    .sort()
    .join('\n');

export function hedgingInsert(
  tenant: Tenant,
  pricingLineId: string,
  line: PlannedLine,
  flags: { postingDate: string; backtrading: boolean }
): { id: string; statement: Statement } {
  const id = newId('mhl');
  return {
    id,
    statement: sql(
      `INSERT INTO metal_hedging_lines
         (id, organisation_id, pricing_line_id, lot_id, quote_day, quantity_kg, price, price_status, price_date,
          backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      id,
      tenant.organisationId,
      pricingLineId,
      line.lotId,
      line.quoteDay,
      line.quantityKg,
      line.price,
      line.status,
      line.priceDate,
      flags.backtrading,
      flags.postingDate,
      tenant.userId
    ),
  };
}

/** The pricing line columns and statuses the engine keeps in step with its hedging lines. */
export function pricingLineUpdate(
  tenant: Tenant,
  pricingLineId: string,
  columns: {
    qpStart: string;
    qpEnd: string;
    quantityKg: string;
    backtrading: boolean;
    qpEstimated?: boolean;
  } | null,
  status: 'open' | 'priced'
): Statement {
  if (!columns) {
    return sql(
      'UPDATE pricing_lines SET status = $1 WHERE organisation_id = $2 AND id = $3',
      status,
      tenant.organisationId,
      pricingLineId
    );
  }
  return sql(
    `UPDATE pricing_lines SET qp_start = $1, qp_end = $2, quantity_kg = $3, backtrading = $4, status = $5,
            qp_estimated = $8
      WHERE organisation_id = $6 AND id = $7`,
    columns.qpStart,
    columns.qpEnd,
    columns.quantityKg,
    columns.backtrading,
    status,
    tenant.organisationId,
    pricingLineId,
    columns.qpEstimated ?? false
  );
}

/** Provenance of the calculated price of a pricing line: the average of its hedging lines. */
export function pricingPriceProvenance(
  tenant: Tenant,
  pricingLineId: string,
  lines: readonly QuotePrice[]
): Statement[] {
  const average = pricingLinePrice(lines);
  if (average.price === null) return [];
  return [
    provenanceStatement(tenant, {
      objectType: 'pricing_line',
      objectId: pricingLineId,
      field: 'price',
      value: usdPerKg(average.price),
      trigger: 'market',
      mode: 'automatic',
      formula: 'average of the prices of its hedging lines',
      inputs: [
        { name: 'hedging lines', value: lines.length },
        { name: 'KNOWN lines', value: lines.filter((l) => l.status === 'KNOWN').length },
        { name: 'status', value: PRICE_STATUS_LABELS[average.status] },
      ],
    }),
  ];
}

/** The reversal of a hedging line: the same figures, negative, pointing at the line it reverses. */
export function reversalStatements(
  tenant: Tenant,
  line: HedgingLine,
  postingDate: string,
  reason: string
): { id: string; statements: Statement[] } {
  const id = newId('mhl');
  const quantity = toDecimalString(mul(amount(line.quantityKg), amount('-1')), 5);
  const statements = [
    sql(
      `INSERT INTO metal_hedging_lines
         (id, organisation_id, pricing_line_id, lot_id, quote_day, quantity_kg, price, price_status, price_date,
          is_reversal, reverses_line_id, backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11, $12, $13)`,
      id,
      tenant.organisationId,
      line.pricingLineId,
      line.lotId,
      line.quoteDay,
      quantity,
      line.price,
      line.status,
      line.priceDate,
      line.id,
      line.backtrading,
      postingDate,
      tenant.userId
    ),
    provenanceStatement(tenant, {
      objectType: 'metal_hedging_line',
      objectId: id,
      field: 'quantity',
      value: kg(quantity),
      trigger: 'manual',
      mode: 'manual',
      formula: 'reversal of the line it reverses: same figures, negative',
      inputs: [
        { name: 'reverses line', value: line.id },
        { name: 'quantity', value: kg(line.quantityKg) },
        { name: 'reason', value: reason },
      ],
    }),
  ];
  return { id, statements };
}

interface Plan {
  pricingLineId: string;
  /** Nothing to write: the active hedging lines already match. */
  unchanged: boolean;
  statements: Statement[];
}

/** One share of the metal with the QP it counts from: a lot (its delivery's date) or the rest. */
interface PlannedPart {
  part: Part;
  qp: ResolvedQp;
  /** The event date is not confirmed: the part's lines are never Fixed. */
  estimated: boolean;
  /** The part's own event date was confirmed (a delivery's actual date). */
  confirmed: boolean;
  days: string[];
  /** What was published for each quote day, before the estimate rule (decides what the report shows). */
  raw: QuotePrice[];
  prices: QuotePrice[];
  lines: PlannedLine[];
}

interface PlannedWithMeta extends PlannedLine {
  dayCount: number;
  ordinal: number;
  part: PlannedPart;
  rawStatus: QuotePrice['status'];
}

const lineKey = (l: { lotId: string | null; quoteDay: string; quantityKg: string }) =>
  `${l.lotId ?? ''}|${l.quoteDay}|${toDecimalString(amount(l.quantityKg), 5)}`;

function kgByMonth(lines: ReadonlyArray<{ quoteDay: string; quantityKg: string }>) {
  const sums = new Map<string, ReturnType<typeof amount>>();
  for (const l of lines) {
    const month = l.quoteDay.slice(0, 7);
    sums.set(month, add(sums.get(month) ?? amount('0'), amount(l.quantityKg)));
  }
  return Object.fromEntries(
    [...sums.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, v]) => [m, toDecimalString(v, 5)])
  );
}

const MOVED_LISTED = 40;

/** Everything one pricing line needs: reversals of what it replaces, new hedging lines, provenance, audit. */
async function planFinalQp(
  tenant: Tenant,
  row: PricingRow,
  input: ParsedPricingInput,
  postingDate: string,
  terms: { rule: QpRule; params: QpParams },
  today: string,
  calendarOf?: (referenceId: string) => Promise<ReferenceCalendar | null>,
  existing?: HedgingLine[]
): Promise<Plan> {
  const resolved = new Map<string, { qp: ResolvedQp; days: string[]; raw: QuotePrice[] }>();
  const parts: PlannedPart[] = [];
  for (const part of mergeUnlotted(
    partsOf(input),
    (p) => p.eventDate ?? terms.params.eventDate ?? input.eventDate
  )) {
    const eventDate = part.eventDate ?? terms.params.eventDate ?? input.eventDate;
    let r = resolved.get(eventDate);
    if (!r) {
      const qp = resolveQp(terms.rule, { ...terms.params, eventDate });
      const { days } = await quoteDaysOf(tenant, row.referenceId, qp, calendarOf);
      r = { qp, days, raw: await priceQuoteDays(tenant, row.referenceId, days) };
      resolved.set(eventDate, r);
    }
    // A lot's share follows its delivery's actual date: confirmed, so it can be Fixed, unless that date
    // only estimates the event (a title transfer not recorded yet). The rest follows the contract's date,
    // confirmed or an estimate.
    const ownDate = part.eventDate !== undefined;
    const estimated = ownDate ? part.eventEstimated === true : input.qpEstimated;
    const confirmed = ownDate ? !estimated : input.eventDriven && !input.qpEstimated;
    const prices = r.raw.map((p) => withEstimate(p, estimated));
    parts.push({
      part,
      qp: r.qp,
      estimated,
      confirmed,
      days: r.days,
      raw: r.raw,
      prices,
      lines: planHedgingLines(part.quantityKg, r.days, prices).map((line) => ({
        ...line,
        lotId: part.lotId,
      })),
    });
  }
  const planned: PlannedWithMeta[] = parts.flatMap((p) =>
    p.lines.map((line, i) => ({
      ...line,
      dayCount: p.days.length,
      ordinal: (i % p.days.length) + 1,
      part: p,
      rawStatus: (p.raw[i % p.days.length] as QuotePrice).status,
    }))
  );
  const estimated = parts.some((p) => p.estimated);
  const main =
    parts.find((p) => p.part.lotId === null && !p.part.deliveryId) ??
    parts.find((p) => p.part.lotId === null) ??
    (parts[0] as PlannedPart);
  const qpStart = parts.map((p) => p.qp.start).sort()[0] as string;
  const qpEnd = parts
    .map((p) => p.qp.end)
    .sort()
    .reverse()[0] as string;
  const active = (existing ?? (await hedgingLinesFor(tenant, row.id))).filter(isActive);
  const diffMode = input.eventDriven;

  // What stays, what leaves, what is new. Event-driven lines are compared line by line (a delivery that
  // moves leaves the other deliveries' lines alone); the others are kept or replaced as a whole.
  const plannedKeys = new Map(planned.map((l) => [lineKey(l), l]));
  const activeKeys = new Map(active.map((l) => [lineKey(l), l]));
  const wholeSame = active.length > 0 && signature(active) === signature(planned);
  const keptKeys = new Set<string>(
    diffMode
      ? [...activeKeys.keys()].filter((k) => plannedKeys.has(k))
      : wholeSame
        ? [...activeKeys.keys()]
        : []
  );
  const removed = active.filter((l) => !keptKeys.has(lineKey(l)));
  let added = planned.filter((l) => !keptKeys.has(lineKey(l)));
  const estimatedChanged = row.qpEstimated !== estimated;
  const inPlace: Array<{ line: HedgingLine; next: PlannedWithMeta }> = [];
  if (estimatedChanged) {
    for (const k of keptKeys) {
      const line = activeKeys.get(k) as HedgingLine;
      const next = plannedKeys.get(k) as PlannedWithMeta;
      if (next.status === line.status && next.price === line.price) continue;
      if (line.status === 'KNOWN') {
        // A KNOWN line is never edited: it is replaced.
        keptKeys.delete(k);
        removed.push(line);
        added.push(next);
      } else inPlace.push({ line, next });
    }
  }
  if (active.length > 0 && removed.length === 0 && added.length === 0 && !estimatedChanged) {
    return { pricingLineId: row.id, unchanged: true, statements: [] };
  }
  added = planned.filter((l) => !keptKeys.has(lineKey(l)));

  // Does the change really affect the hedge? A legacy change (not event-driven) always does. For an event
  // change: a line was Fixed or would be (the old or the new QP covers published prices), or the date was
  // confirmed after the QP had started. Otherwise only exposure moves between months nothing is fixed in:
  // the old lines are replaced in place (no reversal pair on the hedging report), the change history keeps it.
  let reported = !diffMode;
  let reportedBecause = 'not an event change';
  if (diffMode && active.length > 0) {
    const removedPublished =
      removed.some((l) => l.status === 'KNOWN') ||
      (
        await priceQuoteDays(tenant, row.referenceId, [...new Set(removed.map((l) => l.quoteDay))])
      ).some((p) => p.status === 'KNOWN');
    if (removedPublished || added.some((l) => l.rawStatus === 'KNOWN')) {
      reported = true;
      reportedBecause = 'the old or new QP has published prices';
    } else if (added.some((l) => l.part.confirmed && l.part.qp.start <= today)) {
      reported = true;
      reportedBecause = 'the date was confirmed after the QP had started';
    } else reportedBecause = 'no published prices: logged only';
  }

  const history: Statement[] = [];
  if (active.length > 0) {
    const deliveries = new Map<
      string,
      {
        deliveryId: string | null;
        eventDate: string;
        qpMonth: string;
        quantityKg: ReturnType<typeof amount>;
      }
    >();
    for (const p of parts) {
      if (!p.part.deliveryId) continue;
      const key = `${p.part.deliveryId}|${p.qp.start}`;
      const entry = deliveries.get(key) ?? {
        deliveryId: p.part.deliveryId,
        eventDate: p.part.eventDate ?? '',
        qpMonth: p.qp.month,
        quantityKg: amount('0'),
      };
      entry.quantityKg = add(entry.quantityKg, amount(p.part.quantityKg));
      deliveries.set(key, entry);
    }
    const brief = (l: { quoteDay: string; lotId: string | null; quantityKg: string }) => ({
      quoteDay: l.quoteDay,
      lotId: l.lotId,
      quantityKg: l.quantityKg,
    });
    history.push(
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'contract.hedging_rebuilt',
        objectType: 'contract',
        objectId: row.contractId,
        details: {
          pricingLineId: row.id,
          itemId: row.itemId,
          metal: row.metal,
          kind: 'final',
          oldQp: { start: row.qpStart, end: row.qpEnd, estimated: row.qpEstimated },
          newQp: { start: qpStart, end: qpEnd, month: main.qp.month, estimated },
          linesKept: keptKeys.size,
          linesRemoved: removed.length,
          linesAdded: added.length,
          removedLines: removed.slice(0, MOVED_LISTED).map(brief),
          addedLines: added.slice(0, MOVED_LISTED).map(brief),
          quantityBefore: kgByMonth(active),
          quantityAfter: kgByMonth(planned),
          deliveries: [...deliveries.values()].map((d) => ({
            ...d,
            quantityKg: toDecimalString(d.quantityKg, 5),
          })),
          onHedgingReport: reported,
          reportedBecause,
        },
      })
    );
  }

  const updateInPlace = (): Statement[] => {
    const out: Statement[] = [];
    for (const { line, next } of inPlace) {
      out.push(
        sql(
          `UPDATE metal_hedging_lines SET price = $1, price_status = $2, price_date = $3
            WHERE organisation_id = $4 AND id = $5`,
          next.price,
          next.status,
          next.priceDate,
          tenant.organisationId,
          line.id
        )
      );
      if (next.price !== null) {
        out.push(
          provenanceStatement(tenant, {
            objectType: 'metal_hedging_line',
            objectId: line.id,
            field: 'price',
            value: usdPerKg(next.price),
            trigger: 'market',
            mode: 'automatic',
            formula: 'price published for the quote day, else the last known price before it',
            inputs: [
              { name: 'quote day', value: line.quoteDay },
              { name: 'price date', value: next.priceDate ?? '' },
              { name: 'status', value: PRICE_STATUS_LABELS[next.status] },
              { name: 'reference', value: row.referenceName, source: row.market },
            ],
          })
        );
      }
    }
    return out;
  };

  if (active.length > 0 && removed.length === 0 && added.length === 0) {
    // Same lines, but the QP went from estimated to confirmed (or back): their Fixed status follows, the
    // lines that are not KNOWN are updated in place.
    return {
      pricingLineId: row.id,
      unchanged: false,
      statements: [
        ...updateInPlace(),
        sql(
          `UPDATE pricing_lines SET qp_estimated = $1, status = $2 WHERE organisation_id = $3 AND id = $4`,
          estimated,
          pricingLinePrice(planned).status === 'KNOWN' ? 'priced' : 'open',
          tenant.organisationId,
          row.id
        ),
        ...pricingPriceProvenance(tenant, row.id, planned),
        auditStatement({
          organisationId: tenant.organisationId,
          userId: tenant.userId,
          action: 'pricing_line.qp_confirmation_changed',
          objectType: 'pricing_line',
          objectId: row.id,
          details: { contractId: row.contractId, metal: row.metal, qpEstimated: estimated },
        }),
        ...history,
      ],
    };
  }

  const quantity = toDecimalString(amount(input.quantityKgMetal), 5);
  const backtrading = isBacktrading(qpStart, postingDate);
  const statements: Statement[] = [...updateInPlace()];
  for (const line of removed) {
    if (reported) {
      statements.push(
        ...reversalStatements(tenant, line, postingDate, 'quotational period or quantity changed')
          .statements
      );
    } else {
      statements.push(
        sql(
          `DELETE FROM metal_hedging_lines WHERE organisation_id = $1 AND id = $2 AND price_status <> 'KNOWN'`,
          tenant.organisationId,
          line.id
        )
      );
    }
  }
  statements.push(
    provenanceStatement(tenant, {
      objectType: 'pricing_line',
      objectId: row.id,
      field: 'quantityKg',
      value: kg(quantity),
      trigger: 'quantity',
      mode: 'automatic',
      formula: input.quantityBasis?.formula ?? 'contained metal of the contract item',
      inputs: input.quantityBasis?.inputs ?? null,
    })
  );
  for (const line of added) {
    const insert = hedgingInsert(tenant, row.id, line, {
      postingDate,
      backtrading: isBacktrading(line.part.qp.start, postingDate),
    });
    statements.push(
      insert.statement,
      provenanceStatement(tenant, {
        objectType: 'metal_hedging_line',
        objectId: insert.id,
        field: 'quantity',
        value: kg(line.quantityKg),
        trigger: 'quantity',
        mode: 'automatic',
        formula: 'pricing line quantity spread equally over the quote days of the QP',
        inputs: [
          { name: 'quantity to spread', value: kg(line.part.part.quantityKg) },
          { name: 'quote days', value: line.dayCount },
          { name: 'quote day', value: `${line.quoteDay} (${line.ordinal} of ${line.dayCount})` },
          ...(line.lotId ? [{ name: 'lot', value: line.lotId }] : []),
          ...(!line.lotId && line.part.part.deliveryId
            ? [{ name: 'delivery (declared, no lots yet)', value: line.part.part.deliveryId }]
            : []),
        ],
      })
    );
    if (line.price !== null) {
      statements.push(
        provenanceStatement(tenant, {
          objectType: 'metal_hedging_line',
          objectId: insert.id,
          field: 'price',
          value: usdPerKg(line.price),
          trigger: 'market',
          mode: 'automatic',
          formula: 'price published for the quote day, else the last known price before it',
          inputs: [
            { name: 'quote day', value: line.quoteDay },
            { name: 'price date', value: line.priceDate ?? '' },
            { name: 'status', value: PRICE_STATUS_LABELS[line.status] },
            { name: 'reference', value: row.referenceName, source: row.market },
          ],
        })
      );
    }
  }
  statements.push(
    pricingLineUpdate(
      tenant,
      row.id,
      { qpStart, qpEnd, quantityKg: quantity, backtrading, qpEstimated: estimated },
      pricingLinePrice(planned).status === 'KNOWN' ? 'priced' : 'open'
    ),
    ...pricingPriceProvenance(tenant, row.id, planned),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'pricing_line.hedged',
      objectType: 'pricing_line',
      objectId: row.id,
      details: {
        contractId: row.contractId,
        itemId: row.itemId,
        metal: row.metal,
        qpMonth: main.qp.month,
        quantityKg: quantity,
        hedgingLines: planned.length,
        reversedLines: reported ? removed.length : 0,
        replacedLines: reported ? 0 : removed.length,
        backtrading,
        qpEstimated: estimated,
      },
    }),
    ...history
  );
  return { pricingLineId: row.id, unchanged: false, statements };
}

/**
 * A provisional PRICING line (the contract's provisional QP, or the default one): the QP dates and the
 * contained metal are kept on the line, nothing else. It has no hedging lines and so no exposure; its price
 * is read from its own QP when it is listed. Nothing is written when the line is already as it should be.
 */
async function planProvisionalLine(
  tenant: Tenant,
  row: PricingRow,
  input: ParsedPricingInput
): Promise<Plan> {
  const terms = ownQp(row, input.eventDate);
  const qp = resolveQp(terms.rule, terms.params);
  const quantity = toDecimalString(amount(input.quantityKgMetal), 5);
  const estimated = input.qpEstimated;
  if (
    row.qpStart === qp.start &&
    row.qpEnd === qp.end &&
    row.quantityKg !== null &&
    toDecimalString(amount(row.quantityKg), 5) === quantity &&
    row.qpEstimated === estimated
  ) {
    return { pricingLineId: row.id, unchanged: true, statements: [] };
  }
  return {
    pricingLineId: row.id,
    unchanged: false,
    statements: [
      pricingLineUpdate(
        tenant,
        row.id,
        {
          qpStart: qp.start,
          qpEnd: qp.end,
          quantityKg: quantity,
          backtrading: isBacktrading(qp.start, row.postingDate),
          qpEstimated: estimated,
        },
        'open'
      ),
      provenanceStatement(tenant, {
        objectType: 'pricing_line',
        objectId: row.id,
        field: 'quantityKg',
        value: kg(quantity),
        trigger: 'quantity',
        mode: 'automatic',
        formula: input.quantityBasis?.formula ?? 'contained metal of the contract item',
        inputs: input.quantityBasis?.inputs ?? null,
      }),
      // A provisional QP that moves with the event date is part of the contract's change history too (it
      // has no hedging lines, so there is nothing to report on the hedging report).
      ...(row.qpStart !== null && (row.qpStart !== qp.start || row.qpEnd !== qp.end)
        ? [
            auditStatement({
              organisationId: tenant.organisationId,
              userId: tenant.userId,
              action: 'contract.hedging_rebuilt',
              objectType: 'contract',
              objectId: row.contractId,
              details: {
                pricingLineId: row.id,
                itemId: row.itemId,
                metal: row.metal,
                kind: 'provisional',
                oldQp: { start: row.qpStart, end: row.qpEnd, estimated: row.qpEstimated },
                newQp: { start: qp.start, end: qp.end, month: qp.month, estimated },
                linesKept: 0,
                linesRemoved: 0,
                linesAdded: 0,
                quantityBefore: row.quantityKg ? { [row.qpStart.slice(0, 7)]: row.quantityKg } : {},
                quantityAfter: { [qp.start.slice(0, 7)]: quantity },
                onHedgingReport: false,
                reportedBecause: 'a provisional line has no hedging lines',
              },
            }),
          ]
        : []),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'pricing_line.provisional_set',
        objectType: 'pricing_line',
        objectId: row.id,
        details: {
          contractId: row.contractId,
          itemId: row.itemId,
          metal: row.metal,
          qpMonth: qp.month,
          quantityKg: quantity,
          qpEstimated: estimated,
        },
      }),
    ],
  };
}

/**
 * Splits the pricing lines of contract items into hedging lines on their FINAL QP: one line per quote day
 * (and per lot), the quantity spread equally, each priced KNOWN or LAST KNOWN. A pricing line that already
 * has hedging lines is left alone when nothing changed; when its QP or quantity changed, its active lines
 * get reversal lines and new lines take their place. Inputs with `qpKind: 'provisional'` are priced for the
 * provisional invoice and returned in `provisional`; they create no line. All inputs are written atomically.
 * Throws ZodError on bad input, PricingLineNotFoundError, UnknownReferenceError, NoQuoteDaysError,
 * QpParamsError or PricingInputError when a line cannot be built.
 */
export async function generatePricingLines(
  tenant: Tenant,
  inputs: readonly PricingInput[],
  options: GenerationOptions = {}
): Promise<GenerationResult> {
  const testMode = options.testMode ?? (await getTestMode(tenant));
  const dateSchema = postingDateSchema({ testMode, today: options.today ?? todayDate() });
  const groups: Array<{ id: string; statements: Statement[] }> = [];
  const provisional: ProvisionalQpPrice[] = [];
  // Every database call is a Worker subrequest: the rows and calendars the lines need are read once for
  // all of them, not once per line.
  const rows = options.planOnly
    ? new Map(options.planOnly.rows)
    : await pricingRows(
        tenant,
        inputs.map((i) => i.pricingLineId)
      );
  const finalIds = [...rows.values()].filter((r) => r.kind !== 'provisional').map((r) => r.id);
  const existing = new Map<string, HedgingLine[]>();
  // Lines given to plan only are not written yet, so they have no hedging lines to read.
  if (finalIds.length > 0 && !options.planOnly) {
    for (const line of await tenant.db.query<HedgingLine>(
      `${hedgingSelect} WHERE h.organisation_id = $1 AND h.pricing_line_id = ANY($2::text[])
       ORDER BY h.quote_day, h.seq`,
      [tenant.organisationId, finalIds]
    )) {
      existing.set(line.pricingLineId, [...(existing.get(line.pricingLineId) ?? []), line]);
    }
  }
  let calendars: Promise<Map<string, ReferenceCalendar>> | undefined;
  const calendarOf = async (referenceId: string) => {
    calendars ??= calendarsByReference(tenant);
    return (await calendars).get(referenceId) ?? null;
  };
  const planOne = async (raw: PricingInput) => {
    const input = pricingInput.parse(raw);
    const row = rows.get(input.pricingLineId);
    if (!row) throw new PricingLineNotFoundError(input.pricingLineId);
    const postingDate = dateSchema.parse(input.postingDate ?? row.postingDate);
    if (row.kind === 'provisional') {
      // A stored provisional pricing line: QP dates and quantity only, never hedging lines.
      const plan = await planProvisionalLine(tenant, row, input);
      groups.push({ id: row.id, statements: plan.statements });
      return;
    }
    if (input.qpKind === 'provisional') {
      const terms = input.qp ?? PROVISIONAL_QP;
      const price = await priceProvisionalQp(tenant, row.referenceId, terms.rule, {
        ...terms.params,
        eventDate: terms.params.eventDate ?? input.eventDate,
      });
      provisional.push({
        ...price,
        pricingLineId: row.id,
        contractId: row.contractId,
        itemId: row.itemId,
        metal: row.metal,
      });
      return;
    }
    const terms = input.qp ?? ownQp(row, input.eventDate);
    const plan = await planFinalQp(
      tenant,
      row,
      input,
      postingDate,
      terms,
      options.today ?? todayDate(),
      calendarOf,
      existing.get(row.id) ?? []
    );
    groups.push({ id: row.id, statements: plan.statements });
  };
  const { onLineError } = options;
  for (const raw of inputs) {
    if (!onLineError) await planOne(raw);
    else {
      try {
        await planOne(raw);
      } catch (error) {
        onLineError(raw.pricingLineId, error);
      }
    }
  }
  const ids = groups.map((g) => g.id);
  const statements = groups.flatMap((g) => g.statements);
  if (options.planOnly) return { pricingLines: [], provisional, statements };
  if (statements.length > 0) {
    if (!onLineError || groups.length === 1) await tenant.db.batch(statements);
    else {
      try {
        await tenant.db.batch(statements);
      } catch {
        // The batch is atomic, so nothing was written: write each line on its own, so one line that
        // cannot be written does not keep the others from being written.
        for (const group of groups) {
          if (group.statements.length === 0) continue;
          try {
            await tenant.db.batch(group.statements);
          } catch (error) {
            onLineError(group.id, error);
          }
        }
      }
    }
  }
  const pricingLines: MetalPricingLine[] = [];
  if (options.readBack === false) return { pricingLines, provisional };
  for (const id of ids) {
    const line = await getMetalPricingLine(tenant, id);
    if (line) pricingLines.push(line);
  }
  return { pricingLines, provisional };
}

/**
 * Re-reads the prices for the lines that are not KNOWN yet: a line whose quote day has since been
 * published becomes KNOWN, one whose last known price moved takes the new one. KNOWN lines are never
 * touched. Returns how many lines changed.
 */
export async function refreshPrices(tenant: Tenant, pricingLineId: string): Promise<number> {
  const line = await getMetalPricingLine(tenant, pricingLineId);
  if (!line) throw new PricingLineNotFoundError(pricingLineId);
  const active = (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive);
  const open = active.filter((l) => l.status !== 'KNOWN');
  const fresh = (
    await priceQuoteDays(
      tenant,
      line.referenceId,
      open.map((l) => l.quoteDay)
    )
  ).map((p, i) =>
    withEstimate(
      p,
      line.qpEstimated &&
        // A lot's own delivery date confirms a delivery QP, never a title transfer.
        ((open[i] as HedgingLine).lotId === null || line.qpEvent === 'holding_title_certificate')
    )
  );
  const statements: Statement[] = [];
  const next = new Map<string, QuotePrice>();
  open.forEach((l, i) => {
    const f = fresh[i] as QuotePrice;
    if (f.price === l.price && f.status === l.status && f.priceDate === l.priceDate) return;
    next.set(l.id, f);
    statements.push(
      sql(
        `UPDATE metal_hedging_lines SET price = $1, price_status = $2, price_date = $3
         WHERE organisation_id = $4 AND id = $5 AND price_status <> 'KNOWN'`,
        f.price,
        f.status,
        f.priceDate,
        tenant.organisationId,
        l.id
      )
    );
    if (f.price !== null) {
      statements.push(
        provenanceStatement(tenant, {
          objectType: 'metal_hedging_line',
          objectId: l.id,
          field: 'price',
          value: usdPerKg(f.price),
          trigger: 'market',
          mode: 'automatic',
          formula: 'price published for the quote day, else the last known price before it',
          inputs: [
            { name: 'quote day', value: l.quoteDay },
            { name: 'price date', value: f.priceDate ?? '' },
            { name: 'status', value: PRICE_STATUS_LABELS[f.status] },
            { name: 'reference', value: line.referenceName, source: line.market },
          ],
        })
      );
    }
  });
  if (next.size === 0) return 0;
  const merged = active.map((l) => next.get(l.id) ?? l);
  statements.push(
    pricingLineUpdate(
      tenant,
      pricingLineId,
      null,
      pricingLinePrice(merged).status === 'KNOWN' ? 'priced' : 'open'
    ),
    ...pricingPriceProvenance(tenant, pricingLineId, merged),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'pricing_line.prices_refreshed',
      objectType: 'pricing_line',
      objectId: pricingLineId,
      details: { updatedLines: next.size },
    })
  );
  await tenant.db.batch(statements);
  return next.size;
}
