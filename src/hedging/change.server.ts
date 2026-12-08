/**
 * Changing a hedging line. A line is never edited: a change in quantity or price adds a reversal line
 * (the same figures, negative) and a new line with the new figures, so every change stays traceable, as
 * the workbook's "duplicate line, make negative" rule does. For KNOWN lines the database refuses an
 * UPDATE outright (migration 0007); this is the only way to change one.
 */
import { z } from 'zod';
import { auditStatement } from '../db/audit.js';
import type { Statement } from '../db/client.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { postingDateSchema, today as todayDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { amount, decimalString, toDecimalString } from '../units/decimal.js';
import { isBacktrading } from './backtrading.js';
import {
  getHedgingLine,
  getMetalPricingLine,
  hedgingInsert,
  hedgingLinesFor,
  pricingLineUpdate,
  pricingPriceProvenance,
  reversalStatements,
  PricingLineNotFoundError,
} from './hedging.server.js';
import { isActive } from './lines.js';
import { pricingLinePrice } from './plan.js';
import { PRICE_STATUS_LABELS, type QuotePrice } from './quote-price.js';

const positive = decimalString.refine((v) => /[1-9]/.test(v) && !v.startsWith('-'), {
  message: 'Enter a number above zero',
});

/** The new figures: a quantity (kg of metal) and/or a price (USD per kg of metal). */
export const hedgingLineChange = z
  .object({
    quantityKg: positive.optional(),
    price: positive.optional(),
    reason: z.string().trim().min(1).max(200).default('changed by hand'),
    postingDate: z.string().trim().optional(),
  })
  .refine((c) => c.quantityKg !== undefined || c.price !== undefined, {
    message: 'Change the quantity or the price',
  });
export type HedgingLineChange = z.input<typeof hedgingLineChange>;

export class HedgingLineNotFoundError extends Error {
  constructor(id: string) {
    super(`Hedging line ${id} not found`);
    this.name = 'HedgingLineNotFoundError';
  }
}

/** The line is a reversal line, or was already reversed (changed): change the line that replaced it. */
export class HedgingLineStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HedgingLineStateError';
  }
}

export interface ChangeResult {
  reversalId: string;
  newLineId: string;
}

const kg = (quantity: string): string => `${quantity} kg`;
const usd = (price: string): string => `${toDecimalString(amount(price), 6)} USD/kg`;

/**
 * Adds a reversal line and a new line for a hedging line whose quantity or price changes, in one batch
 * with provenance for both lines and an audit row. Quantity and price not given are carried over. The
 * line must be active (not a reversal, not already reversed). Throws HedgingLineNotFoundError,
 * HedgingLineStateError or ZodError.
 */
export async function changeHedgingLine(
  tenant: Tenant,
  lineId: string,
  rawChange: HedgingLineChange,
  options: { today?: string } = {}
): Promise<ChangeResult> {
  const change = hedgingLineChange.parse(rawChange);
  const dateSchema = postingDateSchema({
    testMode: await getTestMode(tenant),
    today: options.today ?? todayDate(),
  });
  const postingDate = dateSchema.parse(change.postingDate);
  const line = await getHedgingLine(tenant, lineId);
  if (!line) throw new HedgingLineNotFoundError(lineId);
  if (!isActive(line)) {
    throw new HedgingLineStateError(
      line.isReversal
        ? 'A reversal line cannot be changed'
        : 'This line was already changed: change the line that replaced it'
    );
  }
  const pricing = await getMetalPricingLine(tenant, line.pricingLineId);
  if (!pricing) throw new PricingLineNotFoundError(line.pricingLineId);

  const quantityKg = change.quantityKg
    ? toDecimalString(amount(change.quantityKg), 5)
    : line.quantityKg;
  const price = change.price ? toDecimalString(amount(change.price), 12) : line.price;
  const status = change.price && line.status === 'UNPRICED' ? 'LAST_KNOWN' : line.status;
  const backtrading = pricing.qpStart ? isBacktrading(pricing.qpStart, postingDate) : false;

  const reversal = reversalStatements(tenant, line, postingDate, change.reason);
  const next = hedgingInsert(
    tenant,
    line.pricingLineId,
    {
      lotId: line.lotId,
      quoteDay: line.quoteDay,
      quantityKg,
      price,
      status,
      priceDate: line.priceDate,
    },
    { postingDate, backtrading }
  );
  const carried = (field: string, value: string, was: string) =>
    provenanceStatement(tenant, {
      objectType: 'metal_hedging_line',
      objectId: next.id,
      field,
      value,
      trigger: 'manual',
      mode: 'manual',
      formula: value === was ? 'carried over from the line it replaces' : 'changed by hand',
      inputs: [
        { name: 'replaces line', value: line.id },
        { name: field === 'quantity' ? 'previous quantity' : 'previous price', value: was },
        { name: 'reason', value: change.reason },
      ],
    });
  const statements: Statement[] = [
    ...reversal.statements,
    next.statement,
    carried('quantity', kg(quantityKg), kg(line.quantityKg)),
    ...(price !== null
      ? [carried('price', usd(price), line.price !== null ? usd(line.price) : '')]
      : []),
  ];

  // The pricing line's price is the average of its active hedging lines, now with the new line.
  const others = (await hedgingLinesFor(tenant, line.pricingLineId)).filter(
    (l) => isActive(l) && l.id !== line.id
  );
  const after: QuotePrice[] = [...others, { price, status, priceDate: line.priceDate }];
  statements.push(
    pricingLineUpdate(
      tenant,
      line.pricingLineId,
      null,
      pricingLinePrice(after).status === 'KNOWN' ? 'priced' : 'open'
    ),
    ...pricingPriceProvenance(tenant, line.pricingLineId, after),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'hedging_line.changed',
      objectType: 'metal_hedging_line',
      objectId: line.id,
      details: {
        reversalId: reversal.id,
        newLineId: next.id,
        quantityKg: { from: line.quantityKg, to: quantityKg },
        price: { from: line.price, to: price },
        status: PRICE_STATUS_LABELS[status],
        reason: change.reason,
      },
    })
  );
  await tenant.db.batch(statements);
  return { reversalId: reversal.id, newLineId: next.id };
}
