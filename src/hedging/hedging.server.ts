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
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema, today as todayDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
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
}

// --- reads ------------------------------------------------------------------------------------

const pricingSelect = `SELECT l.id, l.contract_id AS "contractId", l.item_id AS "itemId",
    CASE c.direction WHEN 'purchase' THEN 'buy' ELSE 'sell' END AS side,
    l.line_kind AS "lineKind", l.metal, l.metal_reference_id AS "referenceId", r.source AS market,
    r.name AS "referenceName", CASE WHEN l.qp_rule = 'spot' THEN 'spot' ELSE 'avg' END AS "qpType",
    l.kind, l.qp_estimated AS "qpEstimated",
    l.qp_rule AS "qpRule", substr(l.qp_start, 1, 7) AS "qpMonth", l.qp_start AS "qpStart",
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

interface PricingRow {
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
  postingDate: string;
  kind: 'final' | 'provisional';
  qpEstimated: boolean;
  qpStart: string | null;
  qpEnd: string | null;
  quantityKg: string | null;
}

async function requirePricingRow(tenant: Tenant, id: string): Promise<PricingRow> {
  const row = await tenant.db.first<PricingRow>(
    `SELECT l.id, l.contract_id AS "contractId", l.item_id AS "itemId", l.metal,
            l.metal_reference_id AS "referenceId", r.name AS "referenceName", r.source AS market,
            l.qp_rule AS "qpRule", l.qp_n AS "qpN", l.qp_offset AS "qpOffset", l.qp_month AS "qpMonth",
            l.posting_date AS "postingDate", l.kind, l.qp_estimated AS "qpEstimated",
            l.qp_start AS "qpStart", l.qp_end AS "qpEnd", trim_scale(l.quantity_kg)::text AS "quantityKg"
       FROM pricing_lines l
       JOIN metal_references r ON r.id = l.metal_reference_id AND r.organisation_id = l.organisation_id
      WHERE l.organisation_id = $1 AND l.id = $2`,
    [tenant.organisationId, id]
  );
  if (!row) throw new PricingLineNotFoundError(id);
  return row;
}

/** The QP terms of the pricing line itself (what the contract says) for an event date. */
function ownQp(row: PricingRow, eventDate: string): { rule: QpRule; params: QpParams } {
  return {
    rule: row.qpRule,
    params: {
      eventDate,
      ...(row.qpN !== null ? { n: row.qpN } : {}),
      ...(row.qpOffset !== null ? { offset: row.qpOffset } : {}),
      ...(row.qpMonth !== null ? { month: row.qpMonth } : {}),
    },
  };
}

interface Part {
  lotId: string | null;
  quantityKg: string;
}

/** The quantity per lot, and what no lot holds (yet) without a lot: lines are kept per lot. */
function partsOf(input: ParsedPricingInput): Part[] {
  const total = amount(input.quantityKgMetal);
  if (!input.lots?.length) {
    return [{ lotId: null, quantityKg: toDecimalString(total, 5) }];
  }
  const parts: Part[] = input.lots.map((l) => ({
    lotId: l.lotId,
    quantityKg: toDecimalString(amount(l.quantityKgMetal), 5),
  }));
  const inLots = input.lots.reduce((sum, l) => add(sum, amount(l.quantityKgMetal)), amount('0'));
  const rest = sub(total, inLots);
  if (rest.num < 0n) throw new PricingInputError('The lots hold more metal than the pricing line');
  if (rest.num > 0n) parts.push({ lotId: null, quantityKg: toDecimalString(rest, 5) });
  return parts;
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

/** Everything one pricing line needs: reversals of what it replaces, new hedging lines, provenance, audit. */
async function planFinalQp(
  tenant: Tenant,
  row: PricingRow,
  input: ParsedPricingInput,
  postingDate: string,
  qp: ResolvedQp
): Promise<Plan> {
  const { days } = await quoteDaysOf(tenant, row.referenceId, qp);
  const estimated = input.qpEstimated;
  const prices = (await priceQuoteDays(tenant, row.referenceId, days)).map((p) =>
    withEstimate(p, estimated)
  );
  const parts = partsOf(input);
  const planned: PlannedLine[] = parts.flatMap((part) =>
    planHedgingLines(part.quantityKg, days, prices).map((line) => ({ ...line, lotId: part.lotId }))
  );
  const active = (await hedgingLinesFor(tenant, row.id)).filter(isActive);
  if (active.length > 0 && signature(active) === signature(planned)) {
    if (row.qpEstimated === estimated) {
      return { pricingLineId: row.id, unchanged: true, statements: [] };
    }
    // Same lines, but the QP went from estimated to confirmed (or back): their Fixed status follows. Lines
    // that are not KNOWN are updated in place; when a KNOWN line would have to change it is replaced below.
    const byKey = new Map(planned.map((l) => [`${l.lotId ?? ''}|${l.quoteDay}`, l]));
    const diffs = active.flatMap((l) => {
      const next = byKey.get(`${l.lotId ?? ''}|${l.quoteDay}`);
      return next && (next.status !== l.status || next.price !== l.price)
        ? [{ line: l, next }]
        : [];
    });
    if (diffs.every((d) => d.line.status !== 'KNOWN')) {
      const inPlace: Statement[] = [];
      for (const { line, next } of diffs) {
        inPlace.push(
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
          inPlace.push(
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
      inPlace.push(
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
        })
      );
      return { pricingLineId: row.id, unchanged: false, statements: inPlace };
    }
  }

  const quantity = toDecimalString(amount(input.quantityKgMetal), 5);
  const backtrading = isBacktrading(qp.start, postingDate);
  const statements: Statement[] = [];
  for (const line of active) {
    statements.push(
      ...reversalStatements(tenant, line, postingDate, 'quotational period or quantity changed')
        .statements
    );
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
  planned.forEach((line, index) => {
    const insert = hedgingInsert(tenant, row.id, line, { postingDate, backtrading });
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
          {
            name: 'quantity to spread',
            value: kg(parts.find((p) => p.lotId === line.lotId)?.quantityKg ?? quantity),
          },
          { name: 'quote days', value: days.length },
          {
            name: 'quote day',
            value: `${line.quoteDay} (${(index % days.length) + 1} of ${days.length})`,
          },
          ...(line.lotId ? [{ name: 'lot', value: line.lotId }] : []),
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
  });
  const average = pricingLinePrice(prices);
  statements.push(
    pricingLineUpdate(
      tenant,
      row.id,
      {
        qpStart: qp.start,
        qpEnd: qp.end,
        quantityKg: quantity,
        backtrading,
        qpEstimated: estimated,
      },
      average.status === 'KNOWN' ? 'priced' : 'open'
    ),
    ...pricingPriceProvenance(tenant, row.id, prices),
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
        qpMonth: qp.month,
        quantityKg: quantity,
        hedgingLines: planned.length,
        reversedLines: active.length,
        backtrading,
        qpEstimated: estimated,
      },
    })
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
  const testMode = await getTestMode(tenant);
  const dateSchema = postingDateSchema({ testMode, today: options.today ?? todayDate() });
  const statements: Statement[] = [];
  const ids: string[] = [];
  const provisional: ProvisionalQpPrice[] = [];
  for (const raw of inputs) {
    const input = pricingInput.parse(raw);
    const row = await requirePricingRow(tenant, input.pricingLineId);
    const postingDate = dateSchema.parse(input.postingDate ?? row.postingDate);
    if (row.kind === 'provisional') {
      // A stored provisional pricing line: QP dates and quantity only, never hedging lines.
      const plan = await planProvisionalLine(tenant, row, input);
      ids.push(row.id);
      statements.push(...plan.statements);
      continue;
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
      continue;
    }
    const terms = input.qp ?? ownQp(row, input.eventDate);
    const qp = resolveQp(terms.rule, {
      ...terms.params,
      eventDate: terms.params.eventDate ?? input.eventDate,
    });
    const plan = await planFinalQp(tenant, row, input, postingDate, qp);
    ids.push(row.id);
    statements.push(...plan.statements);
  }
  if (statements.length > 0) await tenant.db.batch(statements);
  const pricingLines: MetalPricingLine[] = [];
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
  ).map((p) => withEstimate(p, line.qpEstimated));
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
