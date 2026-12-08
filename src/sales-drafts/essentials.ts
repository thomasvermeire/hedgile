/**
 * The essentials of a sales contract as Laimon captures them in chat, which of them are still
 * missing, and the contract wording built from them (the Hedgile sales contract template).
 * Browser-safe: no database, no Claude. Laimon only fills these in; the user checks and edits them.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates';

const decimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, 'Enter a number');
const text = z.string().trim().min(1).max(300);

export const payableSchema = z.object({ metal: text, pct: decimal });
export const qpRuleSchema = z.object({
  metal: text,
  /** The publisher, e.g. LME or Metal Bulletin. */
  market: text,
  /** The price series, e.g. Daily Cash Settlement. */
  reference: text,
  /** How the price is taken, e.g. AVG. */
  type: text.default('AVG'),
  /** When the quotational period is, as the parties wrote it, e.g. "M+1 after the Holding & Title Certificate Date". */
  formula: text,
});

export const essentialsSchema = z.object({
  contractNumber: z
    .string()
    .trim()
    .regex(/^S\d{4,10}$/, 'A sales contract number looks like S118360')
    .optional(),
  customerName: text.optional(),
  /** Set when the customer was linked to master data (business_partners). */
  customerId: z.string().optional(),
  material: text.optional(),
  materialId: z.string().optional(),
  /** Contract quantity in kg of product (exact decimal text). */
  quantityKg: decimal.optional(),
  /** Quantity tolerance in percent, plus or minus. */
  tolerancePct: decimal.optional(),
  payables: z.array(payableSchema).default([]),
  qpRules: z.array(qpRuleSchema).default([]),
  shippingHandlingPerWmt: decimal.optional(),
  treatmentPerWmt: decimal.optional(),
  deliveryDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)').optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code')
    .optional(),
});
export type Essentials = z.infer<typeof essentialsSchema>;

export const emptyEssentials: Essentials = essentialsSchema.parse({});

/** What Laimon must have before the contract can be drafted, in the order it asks. */
export const requiredFields = [
  'customer',
  'material',
  'quantity',
  'tolerance',
  'payable',
  'qp',
  'charges',
  'dates',
] as const;
export type RequiredField = (typeof requiredFields)[number];

export const requiredFieldLabels: Record<RequiredField, string> = {
  customer: 'the customer',
  material: 'the material',
  quantity: 'the quantity',
  tolerance: 'the tolerance (plus or minus %)',
  payable: 'the payable % per metal',
  qp: 'the quotational period rules (market, reference and QP per metal)',
  charges: 'the charges (shipping & handling and treatment, per WMT)',
  dates: 'the delivery date',
};

/** The fields still missing. A customer counts as present only once linked to master data. */
export function missingFields(e: Essentials): RequiredField[] {
  const missing: RequiredField[] = [];
  if (!e.customerId) missing.push('customer');
  if (!e.material) missing.push('material');
  if (!e.quantityKg) missing.push('quantity');
  if (!e.tolerancePct) missing.push('tolerance');
  const payableMetals = new Set(e.payables.map((p) => p.metal.toLowerCase()));
  if (e.payables.length === 0 || e.qpRules.some((q) => !payableMetals.has(q.metal.toLowerCase()))) {
    missing.push('payable');
  }
  if (e.qpRules.length === 0) missing.push('qp');
  if (!e.shippingHandlingPerWmt || !e.treatmentPerWmt) missing.push('charges');
  if (!e.deliveryDate) missing.push('dates');
  return missing;
}

/** What Laimon says next: it asks only for what is still missing. */
export function nextQuestion(missing: readonly RequiredField[]): string {
  if (missing.length === 0) {
    return 'I have everything I need. The contract wording is drafted below: check it, edit it where you like, then generate the PDF.';
  }
  const parts = missing.map((m) => requiredFieldLabels[m]);
  const list =
    parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `To draft the sales contract I still need ${list}.`;
}

/**
 * Merge what Laimon read from the last message into the essentials. A value it did not read (null
 * or absent) never overwrites one already captured; payables and QP rules are merged per metal.
 */
export function mergeEssentials(current: Essentials, patch: Partial<Essentials>): Essentials {
  const merged: Essentials = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || Array.isArray(value)) continue;
    (merged as Record<string, unknown>)[key] = value;
  }
  const byMetal = <T extends { metal: string }>(existing: T[], incoming: T[] | undefined): T[] => {
    const result = [...existing];
    for (const item of incoming ?? []) {
      const i = result.findIndex((r) => r.metal.toLowerCase() === item.metal.toLowerCase());
      if (i >= 0) result[i] = item;
      else result.push(item);
    }
    return result;
  };
  merged.payables = byMetal(current.payables, patch.payables);
  merged.qpRules = byMetal(current.qpRules, patch.qpRules);
  return merged;
}

export interface Clause {
  id: string;
  title: string;
  text: string;
  /** True once the user changed the wording; refreshing the draft then keeps their text. */
  edited: boolean;
}

const TBD = '[to be completed]';

/** "657407.4074" -> "657,407.4074" (text only, no rounding). */
export function groupThousands(value: string): string {
  const [int = '', frac] = value.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${grouped}.${frac}` : grouped;
}

export interface ContractParty {
  name: string;
  number?: string;
  address?: string;
}

/**
 * The Hedgile sales contract template, clause by clause. Every figure comes from the essentials,
 * as typed by the user or read by Laimon and checked by the user; nothing is calculated or invented.
 */
export function buildClauses(e: Essentials, customer?: ContractParty): Clause[] {
  const currency = e.currency ?? TBD;
  const customerText = customer
    ? `${customer.name}${customer.number ? ` (customer ${customer.number})` : ''}${customer.address ? `, ${customer.address}` : ''}`
    : (e.customerName ?? TBD);
  const payable = e.payables.length
    ? e.payables.map((p) => `${p.metal} ${p.pct}%`).join(', ')
    : TBD;
  const qp = e.qpRules.length
    ? e.qpRules
        .map(
          (q) =>
            `${q.metal}: ${q.type} of the ${q.market} ${q.reference}, quotational period ${q.formula}`
        )
        .join('; ')
    : TBD;
  const clauses: Array<[string, string, string]> = [
    [
      'parties',
      'Parties',
      `This contract is made between Hedgile, as seller, and ${customerText}, as buyer.`,
    ],
    ['material', 'Material', `The seller sells and the buyer buys: ${e.material ?? TBD}.`],
    [
      'quantity',
      'Quantity and tolerance',
      `${e.quantityKg ? `${groupThousands(e.quantityKg)} kg of product` : TBD}, with a tolerance of plus or minus ${e.tolerancePct ?? TBD}%.`,
    ],
    [
      'payable',
      'Payable metal',
      `The buyer pays for these percentages of the metal contained in the material (on dry weight): ${payable}.`,
    ],
    [
      'quotational-period',
      'Price and quotational period',
      `The metal price is the average of the published quotes: ${qp}. Invoices are provisional until the quotational period has ended, then final.`,
    ],
    [
      'charges',
      'Charges',
      `Per wet metric ton (WMT) of product: shipping & handling ${e.shippingHandlingPerWmt ?? TBD} and treatment ${e.treatmentPerWmt ?? TBD}, in ${currency}.`,
    ],
    [
      'delivery',
      'Delivery and title',
      `Delivery date: ${e.deliveryDate ?? TBD}. Title passes at delivery, on the date of the holding and title certificate.`,
    ],
    ['currency', 'Currency', `All amounts are in ${currency}.`],
  ];
  return clauses.map(([id, title, body]) => ({ id, title, text: body, edited: false }));
}

/** Rebuild the template from the essentials, keeping the wording the user edited. */
export function refreshClauses(existing: readonly Clause[], built: readonly Clause[]): Clause[] {
  return built.map((clause) => {
    const old = existing.find((c) => c.id === clause.id);
    return old?.edited ? old : clause;
  });
}

export const clauseEditSchema = z.object({
  clauses: z
    .array(z.object({ id: z.string().min(1), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40),
});
