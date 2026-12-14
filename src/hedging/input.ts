/**
 * What the engine takes in: a plain input per pricing line (the contracts module's `pricing_lines` row),
 * independent of how contracts are stored. Browser-safe and pure.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';
import {
  amount,
  decimalString,
  mul,
  roundQuantity,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
import { QP_KINDS, QP_RULES, qpParamsSchema, type QpParams, type QpRule } from './qp';

const positiveDecimal = decimalString.refine((v) => /[1-9]/.test(v) && !v.startsWith('-'), {
  message: 'Enter a quantity above zero',
});

const id = z.string().trim().min(1).max(100);
const isoDate = z.string().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');

/** One pricing line of a contract item, with the quantity and dates the engine needs. */
export const pricingInput = z.object({
  /** The `pricing_lines` row to complete and split into hedging lines. */
  pricingLineId: id,
  /** Contained metal in kg, exact decimal string (see `containedMetalKg`). */
  quantityKgMetal: positiveDecimal,
  /** The date relative QPs count from: the delivery (Holding & Title) date of the contract. */
  eventDate: isoDate,
  /**
   * Final: the pricing line's own QP; creates hedging lines. Provisional: priced for the provisional
   * invoice only (default: the first ten business days of the event month); creates nothing.
   */
  qpKind: z.enum(QP_KINDS).default('final'),
  /**
   * The QP follows an event whose date is not confirmed: the event date above is a best estimate. The
   * hedging lines then stay Not Yet Fixed (never KNOWN) until the actual date replaces the estimate.
   */
  qpEstimated: z.boolean().default(false),
  /** Overrides the pricing line's QP terms (the line's own are used when left out). */
  qp: z.object({ rule: z.enum(QP_RULES), params: qpParamsSchema }).optional(),
  /**
   * The line follows an event (delivery or title transfer) and is not fixed by the contract: a change of
   * the date rebuilds its hedging lines, and only a change that really affects the hedge is reversed.
   */
  eventDriven: z.boolean().default(false),
  /**
   * When the item has lots: each lot's own metal in kg; the rest of the quantity stays without a lot.
   * `eventDate` is the date of the lot's delivery: with it the lot's share has its own QP. It is confirmed
   * unless `eventEstimated`: a delivery date only estimates a title transfer that is not recorded yet.
   */
  lots: z
    .array(
      z.object({
        lotId: id,
        quantityKgMetal: positiveDecimal,
        eventDate: isoDate.optional(),
        eventEstimated: z.boolean().optional(),
        deliveryId: id.optional(),
      })
    )
    .max(500)
    .optional(),
  /**
   * Deliveries without lots: their declared contained metal (story 6b1e8df8), part of the quantity like a
   * lot but without a lot id; `eventDate` as for a lot. Once a delivery has lots it is no longer here.
   */
  declared: z
    .array(
      z.object({
        deliveryId: id,
        quantityKgMetal: positiveDecimal,
        eventDate: isoDate.optional(),
        eventEstimated: z.boolean().optional(),
      })
    )
    .max(500)
    .optional(),
  /** ISO date the lines count for; defaults to the pricing line's posting date; future only in test mode. */
  postingDate: isoDate.optional(),
  /** How the quantity came about, recorded as its provenance (formula text plus named inputs). */
  quantityBasis: z
    .object({
      formula: z.string().trim().min(1).max(300),
      inputs: z
        .array(z.object({ name: z.string().min(1), value: z.union([z.string(), z.number()]) }))
        .max(10),
    })
    .optional(),
});
export type PricingInput = z.input<typeof pricingInput>;
export type ParsedPricingInput = z.output<typeof pricingInput>;

/** The default QP of a provisional pricing: the first ten business days of the event month. */
export const PROVISIONAL_QP: { rule: QpRule; params: QpParams } = {
  rule: 'first_n_business_days',
  params: { n: 10, offset: 0 },
};

/**
 * Contained metal in kg: quantity (kg) x (1 - H2O%) x metal%, rounded once (5 decimals) at the end.
 * Percentages are fractions here, e.g. '0.46'. With a metal % on NWW the water factor is left out.
 */
export function containedMetalKg(input: {
  quantityKgProduct: string | Amount;
  waterPct: string | Amount;
  metalPct: string | Amount;
  metalBasis?: 'NDW' | 'NWW';
}): string {
  const asAmount = (v: string | Amount): Amount => (typeof v === 'string' ? amount(v) : v);
  const wet = asAmount(input.quantityKgProduct);
  const base =
    input.metalBasis === 'NWW' ? wet : mul(wet, sub(amount('1'), asAmount(input.waterPct)));
  return toDecimalString(roundQuantity(mul(base, asAmount(input.metalPct))), 5);
}
