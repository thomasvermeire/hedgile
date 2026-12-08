/**
 * Metal pricing lines and metal hedging lines: generation from contract items, reads and price refresh.
 *
 * Entry points for the contracts module:
 *   generatePricingLines(tenant, inputs)  one pricing line per metal on the FINAL QP, split into
 *                                         hedging lines; provisional QPs are priced, never stored
 *   replacePricingLine(tenant, id, input) a later event: reversal lines plus a new pricing line
 *   hedgingLinesFor(tenant, pricingLineId), listPricingLines(tenant, filter)
 *   refreshPrices(tenant, pricingLineId)  lines that were LAST KNOWN become KNOWN as prices arrive
 * Every figure gets provenance and every write an audit row, in the same `db.batch` as the write.
 * Business rules only: no Hono, no React.
 */
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getPriceReference } from '../prices/prices.server.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema, today as todayDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { amount, toDecimalString } from '../units/decimal.js';
import { isBacktrading } from './backtrading.js';
import { pricingInput, type ParsedPricingInput, type PricingInput } from './input.js';
import {
  isActive,
  viewPricingLine,
  type HedgingLine,
  type PricingLine,
  type PricingLineRow,
} from './lines.js';
import { planHedgingLines, pricingLinePrice, type PlannedHedgingLine } from './plan.js';
import { priceProvisionalQp, type ProvisionalPrice } from './provisional.server.js';
import { resolveQp, type ResolvedQp } from './qp.js';
import { PRICE_STATUS_LABELS, type QuotePrice } from './quote-price.js';
import { priceQuoteDays, quoteDaysOf, UnknownReferenceError } from './quotes.server.js';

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
  /** Today (UTC, ISO) for the default posting date; defaults to the clock. */
  today?: string;
}

/** A provisional QP priced for the provisional invoice, with the item and metal it belongs to. */
export interface ProvisionalQpPrice extends ProvisionalPrice {
  contractId: string;
  itemId: string;
  lotId: string | null;
  metal: string;
}

export interface GenerationResult {
  /** The new pricing lines (FINAL QPs), in input order. */
  pricingLines: PricingLine[];
  /** The provisional QPs, priced and not stored: no pricing line, no hedging line, no exposure. */
  provisional: ProvisionalQpPrice[];
}

// --- reads ------------------------------------------------------------------------------------

const pricingSelect = `SELECT p.id, p.contract_id AS "contractId", p.item_id AS "itemId", p.lot_id AS "lotId",
    p.direction, p.line_kind AS "lineKind", p.metal, p.metal_reference_id AS "referenceId", p.market,
    p.reference_name AS "referenceName", p.qp_type AS "qpType", p.qp_rule AS "qpRule",
    p.qp_month AS "qpMonth", p.qp_start AS "qpStart", p.qp_end AS "qpEnd",
    p.quantity_kg::text AS "quantityKg", p.payable_pct AS "payablePct", p.currency,
    p.is_reversal AS "isReversal", p.reverses_line_id AS "reversesLineId", p.backtrading,
    p.system_date AS "systemDate", p.posting_date AS "postingDate",
    EXISTS (SELECT 1 FROM metal_pricing_lines r
             WHERE r.organisation_id = p.organisation_id AND r.reverses_line_id = p.id) AS reversed
  FROM metal_pricing_lines p`;

const hedgingSelect = `SELECT h.id, h.pricing_line_id AS "pricingLineId", h.quote_day AS "quoteDay",
    h.quantity_kg::text AS "quantityKg", h.price::text AS price, h.price_status AS status,
    h.price_date AS "priceDate", h.is_reversal AS "isReversal", h.reverses_line_id AS "reversesLineId",
    h.backtrading, h.system_date AS "systemDate", h.posting_date AS "postingDate",
    EXISTS (SELECT 1 FROM metal_hedging_lines r
             WHERE r.organisation_id = h.organisation_id AND r.reverses_line_id = h.id) AS reversed
  FROM metal_hedging_lines h`;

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

async function withPrices(tenant: Tenant, rows: PricingLineRow[]): Promise<PricingLine[]> {
  const result: PricingLine[] = [];
  for (const row of rows) {
    result.push(viewPricingLine(row, await hedgingLinesFor(tenant, row.id)));
  }
  return result;
}

export async function getPricingLine(tenant: Tenant, id: string): Promise<PricingLine | null> {
  const row = await tenant.db.first<PricingLineRow>(
    `${pricingSelect} WHERE p.organisation_id = $1 AND p.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? ((await withPrices(tenant, [row]))[0] ?? null) : null;
}

/** The pricing lines of an organisation, oldest first, optionally of one contract, item or lot. */
export async function listPricingLines(
  tenant: Tenant,
  filter: { contractId?: string; itemId?: string; lotId?: string } = {}
): Promise<PricingLine[]> {
  const conditions = ['p.organisation_id = $1'];
  const params: unknown[] = [tenant.organisationId];
  for (const [column, value] of [
    ['contract_id', filter.contractId],
    ['item_id', filter.itemId],
    ['lot_id', filter.lotId],
  ] as const) {
    if (value !== undefined) {
      params.push(value);
      conditions.push(`p.${column} = $${params.length}`);
    }
  }
  const rows = await tenant.db.query<PricingLineRow>(
    `${pricingSelect} WHERE ${conditions.join(' AND ')} ORDER BY p.seq`,
    params
  );
  return withPrices(tenant, rows);
}

// --- writes -----------------------------------------------------------------------------------

const usdPerKg = (price: string): string => `${toDecimalString(amount(price), 6)} USD/kg`;
const kg = (quantity: string): string => `${quantity} kg`;

interface PlannedPricingLine {
  id: string;
  statements: Statement[];
}

function hedgingInsert(
  tenant: Tenant,
  pricingLineId: string,
  line: PlannedHedgingLine,
  flags: { postingDate: string; backtrading: boolean }
): { id: string; statement: Statement } {
  const id = newId('mhl');
  return {
    id,
    statement: sql(
      `INSERT INTO metal_hedging_lines
         (id, organisation_id, pricing_line_id, quote_day, quantity_kg, price, price_status, price_date,
          backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      id,
      tenant.organisationId,
      pricingLineId,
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

/** Everything one pricing line needs to be written: the line, its hedging lines, provenance and audit. */
async function planPricingLine(
  tenant: Tenant,
  input: ParsedPricingInput,
  postingDate: string,
  qp: ResolvedQp
): Promise<PlannedPricingLine> {
  const reference = await getPriceReference(tenant, input.referenceId);
  if (!reference) throw new UnknownReferenceError(input.referenceId);
  if (reference.metal.toLowerCase() !== input.metal.toLowerCase()) {
    throw new PricingInputError(
      `Reference ${reference.name} prices ${reference.metal}, not ${input.metal}`
    );
  }
  const { days } = await quoteDaysOf(tenant, input.referenceId, qp);
  const prices = await priceQuoteDays(tenant, input.referenceId, days);
  const hedging = planHedgingLines(input.quantityKgMetal, days, prices);
  const quantity = toDecimalString(amount(input.quantityKgMetal), 5);
  const backtrading = isBacktrading(qp.start, postingDate);
  const pricingId = newId('mpl');

  const statements: Statement[] = [
    sql(
      `INSERT INTO metal_pricing_lines
         (id, organisation_id, contract_id, item_id, lot_id, direction, line_kind, metal, metal_reference_id,
          market, reference_name, qp_type, qp_rule, qp_month, qp_start, qp_end, quantity_kg, payable_pct,
          currency, backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
      pricingId,
      tenant.organisationId,
      input.contractId,
      input.itemId,
      input.lotId ?? null,
      input.direction,
      input.lineKind,
      reference.metal,
      reference.id,
      reference.source,
      reference.name,
      qp.type,
      input.qpRule,
      qp.month,
      qp.start,
      qp.end,
      quantity,
      input.payablePct ?? null,
      input.currency,
      backtrading,
      postingDate,
      tenant.userId
    ),
    provenanceStatement(tenant, {
      objectType: 'metal_pricing_line',
      objectId: pricingId,
      field: 'quantity',
      value: kg(quantity),
      trigger: 'quantity',
      mode: 'automatic',
      formula: input.quantityBasis?.formula ?? 'metal quantity of the contract item',
      inputs: input.quantityBasis?.inputs ?? null,
    }),
  ];

  hedging.forEach((line, index) => {
    const insert = hedgingInsert(tenant, pricingId, line, { postingDate, backtrading });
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
          { name: 'pricing line quantity', value: kg(quantity) },
          { name: 'quote days', value: hedging.length },
          { name: 'quote day', value: `${line.quoteDay} (${index + 1} of ${hedging.length})` },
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
            { name: 'reference', value: reference.name, source: reference.source },
          ],
        })
      );
    }
  });

  const average = pricingLinePrice(hedging);
  if (average.price !== null) {
    statements.push(
      provenanceStatement(tenant, {
        objectType: 'metal_pricing_line',
        objectId: pricingId,
        field: 'price',
        value: usdPerKg(average.price),
        trigger: 'market',
        mode: 'automatic',
        formula: 'average of the prices of its hedging lines',
        inputs: [
          { name: 'hedging lines', value: hedging.length },
          { name: 'KNOWN lines', value: hedging.filter((l) => l.status === 'KNOWN').length },
          { name: 'status', value: PRICE_STATUS_LABELS[average.status] },
        ],
      })
    );
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'pricing_line.generated',
      objectType: 'metal_pricing_line',
      objectId: pricingId,
      details: {
        contractId: input.contractId,
        itemId: input.itemId,
        lotId: input.lotId ?? null,
        metal: reference.metal,
        qpRule: input.qpRule,
        qpMonth: qp.month,
        quantityKg: quantity,
        hedgingLines: hedging.length,
        backtrading,
      },
    })
  );
  return { id: pricingId, statements };
}

async function parseInputs(
  tenant: Tenant,
  rawInputs: readonly PricingInput[],
  options: GenerationOptions
): Promise<Array<{ input: ParsedPricingInput; postingDate: string; qp: ResolvedQp }>> {
  const testMode = await getTestMode(tenant);
  const schema = postingDateSchema({ testMode, today: options.today ?? todayDate() });
  return rawInputs.map((raw) => {
    const input = pricingInput.parse(raw);
    return {
      input,
      postingDate: schema.parse(input.postingDate),
      qp: resolveQp(input.qpRule, input.qpParams),
    };
  });
}

/**
 * Creates the Metal Pricing Lines of contract items: one per metal on its FINAL QP, each split into
 * hedging lines per quote day and priced (KNOWN or LAST KNOWN). Inputs with `qpKind: 'provisional'`
 * are priced for the provisional invoice and returned in `provisional`; they create no line.
 * All inputs are written atomically or not at all. Throws ZodError on bad input, UnknownReferenceError,
 * NoQuoteDaysError or PricingInputError when a line cannot be built.
 */
export async function generatePricingLines(
  tenant: Tenant,
  inputs: readonly PricingInput[],
  options: GenerationOptions = {}
): Promise<GenerationResult> {
  const parsed = await parseInputs(tenant, inputs, options);
  const statements: Statement[] = [];
  const ids: string[] = [];
  const provisional: ProvisionalQpPrice[] = [];
  for (const { input, postingDate, qp } of parsed) {
    if (input.qpKind === 'provisional') {
      const price = await priceProvisionalQp(
        tenant,
        input.referenceId,
        input.qpRule,
        input.qpParams
      );
      provisional.push({
        ...price,
        contractId: input.contractId,
        itemId: input.itemId,
        lotId: input.lotId ?? null,
        metal: input.metal,
      });
      continue;
    }
    const planned = await planPricingLine(tenant, input, postingDate, qp);
    ids.push(planned.id);
    statements.push(...planned.statements);
  }
  if (statements.length > 0) await tenant.db.batch(statements);
  const pricingLines: PricingLine[] = [];
  for (const id of ids) {
    const line = await getPricingLine(tenant, id);
    if (line) pricingLines.push(line);
  }
  return { pricingLines, provisional };
}

/** The reversal of a hedging line: the same figures, negative, pointing at the line it reverses. */
export function reversalStatements(
  tenant: Tenant,
  line: HedgingLine,
  postingDate: string,
  reason: string
): Statement[] {
  const id = newId('mhl');
  const quantity = toDecimalString(amount(`-${line.quantityKg.replace(/^-/, '')}`), 5);
  return [
    sql(
      `INSERT INTO metal_hedging_lines
         (id, organisation_id, pricing_line_id, quote_day, quantity_kg, price, price_status, price_date,
          is_reversal, reverses_line_id, backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10, $11, $12)`,
      id,
      tenant.organisationId,
      line.pricingLineId,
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
}

async function requireActivePricingLine(tenant: Tenant, id: string): Promise<PricingLineRow> {
  const row = await tenant.db.first<PricingLineRow>(
    `${pricingSelect} WHERE p.organisation_id = $1 AND p.id = $2`,
    [tenant.organisationId, id]
  );
  if (!row) throw new PricingLineNotFoundError(id);
  if (!isActive(row))
    throw new PricingInputError('This pricing line is a reversal or already reversed');
  return row;
}

/**
 * A later event replaces a pricing line: every active hedging line and the pricing line itself get a
 * reversal line (negative, same figures), then the new input is generated as a new pricing line.
 * Atomic. Returns the new pricing line.
 */
export async function replacePricingLine(
  tenant: Tenant,
  pricingLineId: string,
  rawInput: PricingInput,
  options: GenerationOptions = {}
): Promise<PricingLine> {
  const old = await requireActivePricingLine(tenant, pricingLineId);
  const [parsed] = await parseInputs(tenant, [rawInput], options);
  if (!parsed) throw new PricingInputError('No input');
  if (parsed.input.qpKind !== 'final') {
    throw new PricingInputError('Only a final QP creates pricing lines');
  }
  const { input, postingDate, qp } = parsed;
  const planned = await planPricingLine(tenant, input, postingDate, qp);

  const reversalId = newId('mpl');
  const oldQuantity = toDecimalString(amount(`-${old.quantityKg.replace(/^-/, '')}`), 5);
  const statements: Statement[] = [
    sql(
      `INSERT INTO metal_pricing_lines
         (id, organisation_id, contract_id, item_id, lot_id, direction, line_kind, metal, metal_reference_id,
          market, reference_name, qp_type, qp_rule, qp_month, qp_start, qp_end, quantity_kg, payable_pct,
          currency, is_reversal, reverses_line_id, backtrading, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, TRUE, $20, $21, $22, $23)`,
      reversalId,
      tenant.organisationId,
      old.contractId,
      old.itemId,
      old.lotId,
      old.direction,
      old.lineKind,
      old.metal,
      old.referenceId,
      old.market,
      old.referenceName,
      old.qpType,
      old.qpRule,
      old.qpMonth,
      old.qpStart,
      old.qpEnd,
      oldQuantity,
      old.payablePct,
      old.currency,
      old.id,
      old.backtrading,
      postingDate,
      tenant.userId
    ),
    provenanceStatement(tenant, {
      objectType: 'metal_pricing_line',
      objectId: reversalId,
      field: 'quantity',
      value: kg(oldQuantity),
      trigger: 'manual',
      mode: 'manual',
      formula: 'reversal of the pricing line it replaces: same figures, negative',
      inputs: [
        { name: 'reverses line', value: old.id },
        { name: 'quantity', value: kg(old.quantityKg) },
      ],
    }),
  ];
  for (const line of (await hedgingLinesFor(tenant, old.id)).filter(isActive)) {
    statements.push(...reversalStatements(tenant, line, postingDate, 'pricing line replaced'));
  }
  statements.push(
    ...planned.statements,
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'pricing_line.replaced',
      objectType: 'metal_pricing_line',
      objectId: old.id,
      details: { reversalId, newLineId: planned.id },
    })
  );
  await tenant.db.batch(statements);
  const created = await getPricingLine(tenant, planned.id);
  if (!created) throw new PricingLineNotFoundError(planned.id);
  return created;
}

/**
 * Re-reads the prices for the lines that are not KNOWN yet: a line whose quote day has since been
 * published becomes KNOWN, one whose last known price moved takes the new one. KNOWN lines are never
 * touched. Returns how many lines changed.
 */
export async function refreshPrices(tenant: Tenant, pricingLineId: string): Promise<number> {
  const line = await getPricingLine(tenant, pricingLineId);
  if (!line) throw new PricingLineNotFoundError(pricingLineId);
  const active = (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive);
  const open = active.filter((l) => l.status !== 'KNOWN');
  const fresh = await priceQuoteDays(
    tenant,
    line.referenceId,
    open.map((l) => l.quoteDay)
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
  const average = pricingLinePrice(active.map((l) => next.get(l.id) ?? l));
  if (average.price !== null) {
    statements.push(
      provenanceStatement(tenant, {
        objectType: 'metal_pricing_line',
        objectId: pricingLineId,
        field: 'price',
        value: usdPerKg(average.price),
        trigger: 'market',
        mode: 'automatic',
        formula: 'average of the prices of its hedging lines',
        inputs: [
          { name: 'hedging lines', value: active.length },
          {
            name: 'KNOWN lines',
            value: active.filter((l) => (next.get(l.id) ?? l).status === 'KNOWN').length,
          },
          { name: 'status', value: PRICE_STATUS_LABELS[average.status] },
        ],
      })
    );
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'pricing_line.prices_refreshed',
      objectType: 'metal_pricing_line',
      objectId: pricingLineId,
      details: { updatedLines: next.size },
    })
  );
  await tenant.db.batch(statements);
  return next.size;
}
