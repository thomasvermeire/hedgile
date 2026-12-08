/**
 * What the engine takes in: a plain input per metal and QP, independent of how contracts are stored.
 * Browser-safe and pure. `pricingInputsFromItem` turns a contract item (product quantity, water %,
 * metal percentages, lots) into those inputs.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';
import { amount, decimalString, mul, roundQuantity, sub, toDecimalString } from '../units/decimal';
import { QP_KINDS, QP_RULES, qpParamsSchema, type QpParams, type QpRule } from './qp';

const positiveDecimal = decimalString.refine((v) => /[1-9]/.test(v) && !v.startsWith('-'), {
  message: 'Enter a quantity above zero',
});

const id = z.string().trim().min(1).max(100);

/** One metal on one QP of one contract item (or one lot of it). */
export const pricingInput = z.object({
  contractId: id,
  itemId: id,
  /** Set when the item has lots: pricing and hedging lines are kept per lot. */
  lotId: id.nullish(),
  direction: z.enum(['purchase', 'sale']),
  lineKind: z.enum(['physical', 'paper']).default('physical'),
  /** Metal name as the reference carries it, e.g. 'Nickel'. */
  metal: id,
  /** The metal reference (src/markets) whose prices and calendar apply. */
  referenceId: id,
  /** Contained metal in kg, exact decimal string. */
  quantityKgMetal: positiveDecimal,
  /** Final: creates pricing and hedging lines. Provisional: priced for the provisional invoice only. */
  qpKind: z.enum(QP_KINDS).default('final'),
  qpRule: z.enum(QP_RULES),
  qpParams: qpParamsSchema,
  /** Payable %, kept for display: it is applied in the non-metal value, not in the metal quantity. */
  payablePct: decimalString.optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .default('USD'),
  /** ISO date the lines count for; defaults to today, future only in test mode. */
  postingDate: z
    .string()
    .trim()
    .refine((v) => v === '' || isIsoDate(v), 'Enter a valid date (YYYY-MM-DD)')
    .optional(),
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

/** Contained metal in kg: NWW x (1 - H2O%) x metal%, rounded once (5 decimals) at the end. Fractions, e.g. '0.46'. */
export function containedMetalKg(input: {
  quantityKgProduct: string;
  waterPct: string;
  metalPct: string;
}): string {
  const dry = mul(amount(input.quantityKgProduct), sub(amount('1'), amount(input.waterPct)));
  return toDecimalString(roundQuantity(mul(dry, amount(input.metalPct))), 5);
}

export interface ItemMetal {
  metal: string;
  referenceId: string;
  /** Metal % on NDW as a fraction, e.g. '0.4'. */
  metalPct: string;
  payablePct?: string;
  finalQp: { rule: QpRule; params: QpParams };
  /** When set, the provisional QP is priced too (never creates hedging lines). */
  provisionalQp?: { rule: QpRule; params: QpParams };
}

export interface PricingItem {
  contractId: string;
  itemId: string;
  direction: 'purchase' | 'sale';
  lineKind?: 'physical' | 'paper';
  /** Water % on NWW as a fraction, e.g. '0.46'. */
  waterPct: string;
  /** kg of product (NWW); used when the item has no lots. */
  quantityKgProduct?: string;
  /** When the item has lots, each lot keeps its own lines: its product quantity is what counts. */
  lots?: ReadonlyArray<{ lotId: string; quantityKgProduct: string }>;
  metals: readonly ItemMetal[];
  postingDate?: string;
}

/**
 * One final-QP input per payable metal (and per lot), plus one provisional input where the metal has a
 * provisional QP. Contained metal = NWW x (1 - H2O%) x metal%; the payable % is not applied here.
 */
export function pricingInputsFromItem(item: PricingItem): PricingInput[] {
  const parts = item.lots?.length
    ? item.lots.map((l) => ({ lotId: l.lotId, kg: l.quantityKgProduct }))
    : [{ lotId: null, kg: item.quantityKgProduct }];
  const inputs: PricingInput[] = [];
  for (const part of parts) {
    if (part.kg === undefined) throw new RangeError('A contract item needs a quantity or lots');
    for (const m of item.metals) {
      const quantityKgMetal = containedMetalKg({
        quantityKgProduct: part.kg,
        waterPct: item.waterPct,
        metalPct: m.metalPct,
      });
      const base = {
        contractId: item.contractId,
        itemId: item.itemId,
        lotId: part.lotId,
        direction: item.direction,
        lineKind: item.lineKind ?? 'physical',
        metal: m.metal,
        referenceId: m.referenceId,
        quantityKgMetal,
        ...(m.payablePct !== undefined ? { payablePct: m.payablePct } : {}),
        ...(item.postingDate !== undefined ? { postingDate: item.postingDate } : {}),
        quantityBasis: {
          formula: 'NWW × (1 − H2O%) × metal%',
          inputs: [
            { name: 'NWW (kg)', value: part.kg },
            { name: 'H2O%', value: item.waterPct },
            { name: 'metal%', value: m.metalPct },
          ],
        },
      };
      inputs.push({ ...base, qpKind: 'final', qpRule: m.finalQp.rule, qpParams: m.finalQp.params });
      if (m.provisionalQp) {
        inputs.push({
          ...base,
          qpKind: 'provisional',
          qpRule: m.provisionalQp.rule,
          qpParams: m.provisionalQp.params,
        });
      }
    }
  }
  return inputs;
}
