/** Contracts as the browser needs them too (the data access is in contracts.server.ts). */
import { z } from 'zod';
import { analysisBases, type AnalysisBasis } from '../master-data/materials.js';
import { isCurrencyCode } from '../currencies/currencies.js';
import { isIsoDate } from '../posting/dates.js';
import { decimalString } from '../units/decimal.js';
import { unitSchema, type Unit } from '../units/units.js';

export const directions = ['purchase', 'sales'] as const;
export type Direction = (typeof directions)[number];
export const directionSchema = z.enum(directions);

export const directionLabels: Record<
  Direction,
  { singular: string; plural: string; menu: string }
> = {
  purchase: { singular: 'Purchase contract', plural: 'Purchase contracts', menu: 'purchasing' },
  sales: { singular: 'Sales contract', plural: 'Sales contracts', menu: 'sales' },
};

/** The partner role a contract of this direction is made with. */
export const partnerRoleOf = { purchase: 'vendor', sales: 'customer' } as const;

/** The quotational period rules a pricing condition can use. */
export const qpRules = ['spot', 'first_n_business_days', 'month_average', 'fixed_month'] as const;
export type QpRule = (typeof qpRules)[number];

export const qpRuleLabels: Record<QpRule, string> = {
  spot: 'Spot',
  first_n_business_days: 'First n business days',
  month_average: 'Month average',
  fixed_month: 'Fixed month',
};

export interface QpTerms {
  qpRule: QpRule;
  qpN: number | null;
  qpOffset: number | null;
  qpMonth: string | null;
}

/** "Spot", "First 10 business days of M+1", "Average of M", "Fixed month 2026-03". */
export function qpRuleText({ qpRule, qpN, qpOffset, qpMonth }: QpTerms): string {
  const month = qpOffset ? `M+${qpOffset}` : 'M';
  switch (qpRule) {
    case 'spot':
      return 'Spot';
    case 'first_n_business_days':
      return `First ${qpN ?? '?'} business days of ${month}`;
    case 'month_average':
      return `Average of ${month}`;
    case 'fixed_month':
      return `Fixed month ${qpMonth ?? '?'}`;
  }
}

const percentage = decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
  message: 'Enter a percentage between 0 and 100',
});
const positive = decimalString.refine((v) => Number(v) > 0, { message: 'Enter a number above 0' });
const nonNegative = decimalString.refine((v) => Number(v) >= 0, {
  message: 'Enter a number of 0 or more',
});
const optionalNonNegative = z
  .union([nonNegative, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .union([z.string().trim().max(200), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

/** Left out keeps what is stored; an empty text clears it. */
const referenceText = z.string().trim().max(60).nullish();

const month = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month as YYYY-MM');

/**
 * A pricing condition: which reference prices a metal of the item, how much of it is payable and
 * the QP rule. The quantity defaults to the item's quantity.
 */
export const pricingConditionInput = z
  .object({
    metalReferenceId: z.string().trim().min(1, 'Choose a metal reference'),
    payablePct: percentage,
    qpRule: z.enum(qpRules),
    qpN: z.number().int().min(1).max(31).nullish(),
    qpOffset: z.number().int().min(0).max(24).nullish(),
    qpMonth: month.nullish(),
    quantity: positive.nullish(),
    unit: unitSchema.nullish(),
  })
  .superRefine((c, ctx) => {
    if (c.qpRule === 'first_n_business_days' && !c.qpN) {
      ctx.addIssue({ code: 'custom', path: ['qpN'], message: 'Enter the number of business days' });
    }
    if (c.qpRule === 'fixed_month' && !c.qpMonth) {
      ctx.addIssue({ code: 'custom', path: ['qpMonth'], message: 'Enter the month (YYYY-MM)' });
    }
  });
export type PricingConditionInput = z.input<typeof pricingConditionInput>;

const optionalPercentage = z
  .union([percentage, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const qualityLineInput = z
  .object({
    element: z.string().trim().min(1).max(10),
    percentage,
    basis: z.enum(analysisBases),
    /** The contract's limits for the element (either may be left out). */
    minPct: optionalPercentage,
    maxPct: optionalPercentage,
  })
  .refine((q) => q.minPct === null || q.maxPct === null || Number(q.minPct) <= Number(q.maxPct), {
    path: ['maxPct'],
    message: 'The maximum is below the minimum',
  });

export const contractItemInput = z.object({
  materialId: z.string().trim().min(1, 'Choose a material'),
  quantity: positive,
  unit: unitSchema,
  tolerancePct: percentage.optional().default('0'),
  qualitySpec: optionalText,
  /** Left out: the material's typical analysis. An empty list: no quality lines. */
  quality: z.array(qualityLineInput).max(40).optional(),
  pricing: z.array(pricingConditionInput).max(20).default([]),
});
export type ContractItemInput = z.input<typeof contractItemInput>;

export const chargeInput = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .transform((v) => v.toUpperCase()),
  description: optionalText,
  amountPerWmt: nonNegative,
});

export const containerLimitInput = z.object({
  containerType: z.string().trim().min(1).max(40),
  maxWmt: positive,
});

/** The contract as entered; the posting date is validated separately (it depends on test mode). */
export const contractInput = z
  .object({
    direction: directionSchema,
    partnerId: z.string().trim().min(1, 'Choose a partner'),
    startDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    endDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isCurrencyCode, 'Choose a currency from the list'),
    /** The counterparty's number for this contract (e.g. P118317); also the client reference on certificates. */
    externalNumber: referenceText,
    /** The counterparty's own reference on their documents. */
    counterpartyReference: referenceText,
    provisionalPct: percentage.optional().default('90'),
    spotExchangeRate: positive.optional().default('1'),
    deliveryDate: z
      .union([
        z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
        z.literal(''),
        z.null(),
      ])
      .optional()
      .transform((v) => (v ? v : null)),
    fixedCosts: optionalNonNegative,
    freightReimbursement: optionalNonNegative,
    charges: z.array(chargeInput).max(20).default([]),
    containerLimits: z.array(containerLimitInput).max(20).default([]),
    items: z.array(contractItemInput).min(1, 'A contract needs at least one item').max(50),
  })
  .superRefine((c, ctx) => {
    if (isIsoDate(c.startDate) && isIsoDate(c.endDate) && c.endDate < c.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The end date is before the start',
      });
    }
    const dup = (values: string[]) => new Set(values).size !== values.length;
    if (dup(c.charges.map((x) => x.code))) {
      ctx.addIssue({ code: 'custom', path: ['charges'], message: 'Each charge code once' });
    }
    if (dup(c.containerLimits.map((x) => x.containerType))) {
      ctx.addIssue({
        code: 'custom',
        path: ['containerLimits'],
        message: 'Each container type once',
      });
    }
    c.items.forEach((item, i) => {
      if (dup(item.pricing.map((p) => p.metalReferenceId))) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'pricing'],
          message: 'Each metal reference once per item',
        });
      }
    });
  });
export type ContractInput = z.input<typeof contractInput>;
export type ParsedContractInput = z.output<typeof contractInput>;

export interface QualityLine {
  element: string;
  percentage: string;
  basis: AnalysisBasis;
  /** The contract's limits (null: none); absent on a typical analysis. */
  minPct?: string | null;
  maxPct?: string | null;
}

export interface PricingCondition extends QpTerms {
  id: string;
  itemId: string;
  metalReferenceId: string;
  metal: string;
  referenceName: string;
  payablePct: string;
  quantity: string;
  unit: Unit;
}

export interface ContractItem {
  id: string;
  contractId: string;
  lineNo: number;
  materialId: string;
  materialCode: string;
  materialName: string;
  quantity: string;
  unit: Unit;
  tolerancePct: string;
  qualitySpec: string | null;
  quality: QualityLine[];
  pricing: PricingCondition[];
}

export interface Charge {
  code: string;
  description: string | null;
  amountPerWmt: string;
}

export interface ContainerLimit {
  containerType: string;
  maxWmt: string;
}

export interface ContractSummary {
  id: string;
  direction: Direction;
  number: string;
  partnerId: string;
  partnerName: string;
  partnerNumber: string;
  startDate: string;
  endDate: string;
  currency: string;
  status: 'open' | 'closed';
  systemDate: string;
  postingDate: string;
  externalNumber: string | null;
  counterpartyReference: string | null;
}

/** A row of the contracts list: the summary and the materials of the contract's items (for the filter). */
export interface ContractListRow extends ContractSummary {
  materials: { id: string; code: string; name: string }[];
}

export interface ContractDetail extends ContractSummary {
  provisionalPct: string;
  spotExchangeRate: string;
  deliveryDate: string | null;
  fixedCosts: string | null;
  freightReimbursement: string | null;
  charges: Charge[];
  containerLimits: ContainerLimit[];
  items: ContractItem[];
}

export interface PricingLine extends QpTerms {
  id: string;
  contractId: string;
  itemId: string;
  metalReferenceId: string;
  metal: string;
  referenceName: string;
  payablePct: string;
  quantity: string;
  unit: Unit;
  status: 'open' | 'priced';
  postingDate: string;
}
