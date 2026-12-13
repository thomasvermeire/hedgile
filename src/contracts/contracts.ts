/** Contracts as the browser needs them too (the data access is in contracts.server.ts). */
import { z } from 'zod';
import { analysisBases, type AnalysisBasis } from '../master-data/materials.js';
import { isCurrencyCode } from '../currencies/currencies.js';
import { isCountryCode } from '../ui/countries.js';
import {
  incotermRules,
  incotermVersions,
  type IncotermRule,
  type IncotermVersion,
} from './incoterms.js';
import { isIsoDate } from '../posting/dates.js';
import {
  chargeBases,
  chargeDirections,
  type ChargeBasis,
  type ChargeDirection,
} from './charges.js';
import { decimalString } from '../units/decimal.js';
import type { OtherCondition } from './other-conditions.js';
import { normaliseElements, penaltyRateBases, penaltyUnits, type Penalty } from './penalties.js';
import { unitSchema, type Unit } from '../units/units.js';
import { moistureBasisProblem } from '../quality/contractual.js';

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

/**
 * A pricing line is `final` (settles the contract, creates the hedging lines) or `provisional`
 * (prices the provisional invoice only; optional, at most one per metal).
 */
export const pricingKinds = ['final', 'provisional'] as const;
export type PricingKind = (typeof pricingKinds)[number];
export const pricingKindLabels: Record<PricingKind, string> = {
  final: 'Final',
  provisional: 'Provisional',
};

/**
 * The event a QP month can hang on instead of the delivery month: the month stays unknown until the
 * event's date is recorded on the contract, then it is the event's month plus the M+ offset.
 */
export const qpEvents = ['holding_title_certificate', 'delivery'] as const;
export type QpEvent = (typeof qpEvents)[number];
export const qpEventSchema = z.enum(qpEvents);
export const qpEventLabels: Record<QpEvent, string> = {
  holding_title_certificate: 'Holding title certificate',
  delivery: 'Delivery',
};

export interface QpTerms {
  qpRule: QpRule;
  qpN: number | null;
  qpOffset: number | null;
  qpMonth: string | null;
  /** Set: the month follows the event's date (`qpMonth` is null until it is known). */
  qpEvent?: QpEvent | null;
}

/**
 * The QP month the contract itself names, or null when the month follows a date: `fixed_month`, and a
 * `month_average` of a stated calendar month with no event (bug 6b1f1136: the calculation stays the month
 * average, the month is fixed by the contract). An event line's month (filled once the event date is known)
 * is not a contract month.
 */
export function contractQpMonth({
  qpRule,
  qpMonth,
  qpEvent,
}: Pick<QpTerms, 'qpRule' | 'qpMonth' | 'qpEvent'>): string | null {
  if (!qpMonth) return null;
  if (qpRule === 'fixed_month') return qpMonth;
  if (qpRule === 'month_average' && !qpEvent) return qpMonth;
  return null;
}

/**
 * "Spot", "First 10 business days of M+1", "Average of M", "Average of 2019-04", "Fixed month 2026-03",
 * "Average of M+1 of the holding title certificate" (an event month).
 */
export function qpRuleText({ qpRule, qpN, qpOffset, qpMonth, qpEvent }: QpTerms): string {
  const base = qpOffset ? `M+${qpOffset}` : 'M';
  const month = qpEvent ? `${base} of the ${qpEventLabels[qpEvent].toLowerCase()}` : base;
  switch (qpRule) {
    case 'spot':
      return 'Spot';
    case 'first_n_business_days':
      return `First ${qpN ?? '?'} business days of ${month}`;
    case 'month_average':
      return `Average of ${contractQpMonth({ qpRule, qpMonth, qpEvent }) ?? month}`;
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
const optionalMonth = z
  .union([month, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalDate = z
  .union([
    z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((v) => (v ? v : null));
/** Whole days (0 or more), typed as a number or digits; empty is not set. */
const optionalDays = z
  .union([z.number(), z.string().trim(), z.null()])
  .optional()
  .transform((v, ctx): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : /^\d+$/.test(v) ? Number(v) : Number.NaN;
    if (!Number.isInteger(n) || n < 0 || n > 3650) {
      ctx.addIssue({ code: 'custom', message: 'Enter a whole number of days' });
      return z.NEVER;
    }
    return n;
  });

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
    /** Left out: final. */
    kind: z.enum(pricingKinds).optional().default('final'),
    /** Ties the QP month to an event (with qpOffset) instead of the delivery month. */
    qpEvent: z.enum(qpEvents).nullish(),
    quantity: positive.nullish(),
    unit: unitSchema.nullish(),
  })
  .superRefine((c, ctx) => {
    if (c.qpEvent) {
      if (c.qpRule !== 'first_n_business_days' && c.qpRule !== 'month_average') {
        ctx.addIssue({
          code: 'custom',
          path: ['qpEvent'],
          message: 'An event month needs the rule First n business days or Month average',
        });
      }
      if (c.qpMonth) {
        ctx.addIssue({
          code: 'custom',
          path: ['qpMonth'],
          message: 'The month follows the event: leave the fixed month empty',
        });
      }
    }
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
    /** The contract's limits for the element (either may be left out): the item's Contractual analysis. */
    minPct: optionalPercentage,
    maxPct: optionalPercentage,
    /** The figure the contract states for the element (guaranteed or typical); the Contractual stage value. */
    contractualPct: optionalPercentage,
  })
  .refine((q) => q.minPct === null || q.maxPct === null || Number(q.minPct) <= Number(q.maxPct), {
    path: ['maxPct'],
    message: 'The maximum is below the minimum',
  })
  .refine((q) => moistureBasisProblem(q) === null, {
    path: ['basis'],
    message: 'Moisture (H2O) is stated on the wet basis (NWW)',
  });

/** What an item's quantity is stated in. */
export const quantityBases = ['wet_product', 'dry_product', 'contained_metal'] as const;
export type QuantityBasis = (typeof quantityBases)[number];
export const quantityBasisLabels: Record<QuantityBasis, string> = {
  wet_product: 'Wet product (WMT)',
  dry_product: 'Dry product (DMT)',
  contained_metal: 'Contained metal',
};

/** Who may use the quantity tolerance. */
export const toleranceHolders = ['buyer', 'seller'] as const;
export type ToleranceHolder = (typeof toleranceHolders)[number];
export const toleranceHolderLabels: Record<ToleranceHolder, string> = {
  buyer: 'Buyer',
  seller: 'Seller',
};

export const contractTypes = ['spot', 'term'] as const;
export type ContractType = (typeof contractTypes)[number];
export const contractTypeLabels: Record<ContractType, string> = { spot: 'Spot', term: 'Term' };

const emptyToNull = (v: unknown) => (v === '' ? null : v);
const rulesText = incotermRules.join(', ');

/** The quantity basis and its element as typed (shared by contract items and call-offs); empty is not set. */
export const quantityBasisField = z.preprocess(emptyToNull, z.enum(quantityBases).nullish());
export const quantityBasisElementField = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .regex(/^[A-Z][a-z]?$/, 'Enter an element symbol such as Ni')
    .nullish()
);

export const contractItemInput = z
  .object({
    materialId: z.string().trim().min(1, 'Choose a material'),
    quantity: positive,
    unit: unitSchema,
    tolerancePct: percentage.optional().default('0'),
    /** Who may use the tolerance; empty is not set. */
    toleranceOption: z.preprocess(emptyToNull, z.enum(toleranceHolders).nullish()),
    /** What the quantity is stated in; empty is not set. */
    quantityBasis: quantityBasisField,
    /** The element when the basis is contained metal (e.g. Ni). */
    quantityBasisElement: quantityBasisElementField,
    /** Country of origin: ISO 3166 alpha-2 code and the text as printed; empty is not set. */
    originCountry: z.preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim().toUpperCase()) : v),
      z
        .string()
        .refine(isCountryCode, 'Choose a country from the list (ISO 3166 code, e.g. NC)')
        .nullish()
    ),
    originText: optionalText,
    qualitySpec: optionalText,
    /** Left out: the material's typical analysis. An empty list: no quality lines. */
    quality: z.array(qualityLineInput).max(40).optional(),
    pricing: z.array(pricingConditionInput).max(20).default([]),
  })
  .superRefine((item, ctx) => {
    if (item.quantityBasis === 'contained_metal' && !item.quantityBasisElement) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityBasisElement'],
        message: 'Enter the element of the contained metal',
      });
    }
    if (item.quantityBasis !== 'contained_metal' && item.quantityBasisElement) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityBasisElement'],
        message: 'An element belongs to the basis Contained metal only',
      });
    }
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
  /** The unit cost, a positive number (see charges.ts); the name is kept from when charges were per WMT only. */
  amountPerWmt: nonNegative,
  unitBasis: z.enum(chargeBases).optional().default('wmt'),
  /** Deducted from the price (the default) or added to it. */
  direction: z.enum(chargeDirections).optional().default('deduct'),
  /** The element of a per-lb-payable charge (e.g. Ni). */
  element: z
    .union([z.string().trim().max(10), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  /** Defaults to the contract currency; it must be that currency. */
  currency: z
    .union([z.string().trim().toUpperCase(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});

/**
 * An other pricing condition: a lump sum for the whole contract (no basis), deducted or added. The
 * amount is a positive number (the direction gives the sign, as for charges); the currency defaults to
 * the contract currency and must be that currency (there is no exchange rate yet).
 */
export const otherConditionInput = z.object({
  description: z.string().trim().min(1, 'Describe the condition').max(200),
  direction: z.enum(chargeDirections).optional().default('deduct'),
  amount: decimalString
    .refine((v) => !v.startsWith('-') && /[1-9]/.test(v), {
      message: 'Enter an amount above 0',
      abort: true,
    })
    .refine((v) => /^\d+(\.\d{1,5})?$/.test(v), 'Enter an amount with at most 5 decimals'),
  currency: z
    .union([z.string().trim().toUpperCase(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});

const penaltyNumber = (what: string) =>
  decimalString
    .refine((v) => !v.startsWith('-'), `${what} cannot be negative`)
    .refine((v) => /^\d+(\.\d{1,5})?$/.test(v), `${what}: at most 5 decimals`);

/** A form sends the pro rata flag as text. */
const flag = z
  .union([z.boolean(), z.enum(['true', 'false', 'on', 'yes', 'no', ''])])
  .optional()
  .transform((v) => v === true || v === 'true' || v === 'on' || v === 'yes');

/**
 * One row of the impurity penalty schedule: an element (or a sum such as Pb+Zn) with its free limit,
 * the step and the rate per step above it, an optional rejection limit and cap. The currency defaults
 * to the contract currency and must be that currency. `itemLineNo` ties the row to one item; empty
 * means the whole contract.
 */
export const penaltyInput = z
  .object({
    itemLineNo: z
      .union([z.number().int().min(1), z.string().trim().regex(/^\d+$/), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v === '' || v === null || v === undefined ? null : Number(v))),
    elements: z
      .string()
      .trim()
      .transform((v, ctx) => {
        const n = normaliseElements(v);
        if (!n) {
          ctx.addIssue({
            code: 'custom',
            message: 'Enter an element symbol such as As, or a sum such as Pb+Zn',
          });
          return z.NEVER;
        }
        return n;
      }),
    unit: z.enum(penaltyUnits, { error: 'Choose %, ppm or g/dmt' }),
    freeLimit: penaltyNumber('The free limit'),
    step: penaltyNumber('The step').refine((v) => /[1-9]/.test(v), 'The step must be above 0'),
    ratePerStep: penaltyNumber('The rate'),
    currency: z
      .union([z.string().trim().toUpperCase(), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    rateBasis: z
      .enum(penaltyRateBases, { error: 'Choose per dmt or per wmt' })
      .optional()
      .default('dmt'),
    rejectionLimit: z
      .union([penaltyNumber('The rejection limit'), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    proRata: flag,
    cap: z
      .union([penaltyNumber('The cap'), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .superRefine((p, ctx) => {
    if (p.rejectionLimit !== null && Number(p.rejectionLimit) <= Number(p.freeLimit)) {
      ctx.addIssue({
        code: 'custom',
        path: ['rejectionLimit'],
        message: 'The rejection limit must be above the free limit',
      });
    }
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
    /** Our contract number as the buyer writes it (see migration 0022 for the mapping of numbers). */
    ourReference: referenceText,
    /** When the goods are expected (YYYY-MM) and when they are expected to ship. */
    expectedDeliveryMonth: optionalMonth,
    expectedShipmentMonth: optionalMonth,
    /** Days after the provisional / final invoice that payment is due; empty is not set. */
    paymentDaysProvisional: optionalDays,
    paymentDaysFinal: optionalDays,
    /** The most freight that is reimbursed, in the contract currency. */
    freightReimbursementCap: optionalNonNegative,
    /** The date of the holding title certificate (an event a QP month can follow). */
    holdingTitleDate: optionalDate,
    /** Delivery terms: one of the Incoterms rules, the named place as printed, the version (2020 unless 2010). */
    incoterm: z.preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim().toUpperCase()) : v),
      z.enum(incotermRules, { error: `Choose an Incoterms 2020 rule: ${rulesText}` }).nullish()
    ),
    incotermPlace: optionalText,
    incotermVersion: z.preprocess(
      emptyToNull,
      z.enum(incotermVersions, { error: 'The Incoterms version is 2020 or 2010' }).nullish()
    ),
    /** Spot (one delivery; Hedgile makes its call-off) or term; empty is not stated. */
    contractType: z
      .preprocess(emptyToNull, z.enum(contractTypes).nullish())
      .transform((v) => v ?? null),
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
    otherConditions: z.array(otherConditionInput).max(20).default([]),
    penalties: z.array(penaltyInput).max(20).default([]),
    containerLimits: z.array(containerLimitInput).max(20).default([]),
    items: z.array(contractItemInput).min(1, 'A contract needs at least one item').max(50),
  })
  .superRefine((c, ctx) => {
    if (!c.incoterm && c.incotermPlace) {
      ctx.addIssue({
        code: 'custom',
        path: ['incoterm'],
        message: 'Choose the Incoterms rule the named place belongs to',
      });
    }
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
    c.charges.forEach((charge, i) => {
      if (charge.unitBasis === 'payable_lb' && !charge.element) {
        ctx.addIssue({
          code: 'custom',
          path: ['charges', i, 'element'],
          message: 'Choose the metal a per lb payable charge is on',
        });
      }
      if (charge.unitBasis !== 'payable_lb' && charge.element) {
        ctx.addIssue({
          code: 'custom',
          path: ['charges', i, 'element'],
          message: 'An element belongs to the basis per lb payable only',
        });
      }
      if (charge.currency && c.currency && charge.currency !== c.currency.toUpperCase()) {
        ctx.addIssue({
          code: 'custom',
          path: ['charges', i, 'currency'],
          message: 'Charges are in the contract currency',
        });
      }
    });
    c.otherConditions.forEach((other, i) => {
      if (other.currency && c.currency && other.currency !== c.currency.toUpperCase()) {
        ctx.addIssue({
          code: 'custom',
          path: ['otherConditions', i, 'currency'],
          message: `Other pricing conditions are in the contract currency (${c.currency.toUpperCase()}) until exchange rates exist`,
        });
      }
    });
    c.penalties.forEach((penalty, i) => {
      if (penalty.currency && c.currency && penalty.currency !== c.currency.toUpperCase()) {
        ctx.addIssue({
          code: 'custom',
          path: ['penalties', i, 'currency'],
          message: `Penalties are in the contract currency (${c.currency.toUpperCase()}) until exchange rates exist`,
        });
      }
      if (penalty.itemLineNo !== null && penalty.itemLineNo > c.items.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['penalties', i, 'itemLineNo'],
          message: 'The contract has no such item',
        });
      }
    });
    const scopes = c.penalties.map((x) => `${x.itemLineNo ?? 0}:${x.elements}`);
    scopes.forEach((scope, i) => {
      if (scopes.indexOf(scope) !== i) {
        ctx.addIssue({
          code: 'custom',
          path: ['penalties', i, 'elements'],
          message: 'Each element (or sum) once',
        });
      }
    });
    if (dup(c.containerLimits.map((x) => x.containerType))) {
      ctx.addIssue({
        code: 'custom',
        path: ['containerLimits'],
        message: 'Each container type once',
      });
    }
    c.items.forEach((item, i) => {
      if (dup(item.pricing.map((p) => `${p.kind}:${p.metalReferenceId}`))) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'pricing'],
          message: 'Each metal reference once per item and kind (final, provisional)',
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
  /** The figure the contract states (null: none, the cautious bound stands in). */
  contractualPct?: string | null;
}

export interface PricingCondition extends QpTerms {
  id: string;
  itemId: string;
  kind: PricingKind;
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
  toleranceOption: ToleranceHolder | null;
  /** ISO 3166 alpha-2 code and the text as printed; null on a contract saved before migration 0030. */
  originCountry?: string | null;
  originText?: string | null;
  quantityBasis: QuantityBasis | null;
  quantityBasisElement: string | null;
  qualitySpec: string | null;
  quality: QualityLine[];
  pricing: PricingCondition[];
}

export interface Charge {
  code: string;
  description: string | null;
  /** The unit cost per `unitBasis`, a positive number. */
  amountPerWmt: string;
  unitBasis: ChargeBasis;
  /** Deducted from or added to the price. */
  direction: ChargeDirection;
  /** The element of a payable_lb charge, else null. */
  element: string | null;
  currency: string;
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
  ourReference: string | null;
  /** Delivery terms (migration 0030); null when not set. */
  incoterm?: IncotermRule | null;
  incotermPlace?: string | null;
  incotermVersion?: IncotermVersion | null;
  /** Spot or term; null on a contract saved before the type existed. */
  contractType?: ContractType | null;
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
  freightReimbursementCap: string | null;
  expectedDeliveryMonth: string | null;
  expectedShipmentMonth: string | null;
  paymentDaysProvisional: number | null;
  paymentDaysFinal: number | null;
  holdingTitleDate: string | null;
  charges: Charge[];
  /** Lump sums for the whole contract (see other-conditions.ts); none on a contract saved before them. */
  otherConditions?: OtherCondition[];
  /** The impurity penalty schedule; empty when the contract has none (optional for older callers). */
  penalties?: Penalty[];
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
  kind: PricingKind;
  /** The QP follows an event whose date is not confirmed: it was resolved from the best estimate. */
  qpEstimated: boolean;
  status: 'open' | 'priced';
  postingDate: string;
}

/**
 * The pricing line that prices `metal` for an invoice of `kind`: for a provisional invoice the
 * provisional line when the metal has one, otherwise its final line; for a final invoice (and the
 * hedging lines) always the final line. `metal` is the reference's metal name, as stored on the line.
 */
export function pricingLineFor<T extends { metal: string; kind: PricingKind }>(
  conditions: readonly T[],
  metal: string,
  kind: PricingKind
): T | undefined {
  const ofMetal = conditions.filter((c) => c.metal === metal);
  const final = ofMetal.find((c) => c.kind === 'final');
  if (kind === 'final') return final;
  return ofMetal.find((c) => c.kind === 'provisional') ?? final;
}

/** The final pricing lines only (what settlement, the hedging lines and the contract value use). */
export function finalLines<T extends { kind: PricingKind }>(conditions: readonly T[]): T[] {
  return conditions.filter((c) => c.kind === 'final');
}

/** `month` (YYYY-MM) moved by `months` (UTC calendar arithmetic). */
export function monthPlus(month: string, months: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7);
}

/**
 * The QP month of an event-based pricing line: the month of the event's date plus the M+ offset, or
 * null while the event date is not known. `dates` are the contract's event dates (ISO or null).
 */
export function eventMonth(
  event: QpEvent,
  offset: number | null,
  dates: { deliveryDate: string | null; holdingTitleDate: string | null }
): string | null {
  const date = event === 'delivery' ? dates.deliveryDate : dates.holdingTitleDate;
  return date ? monthPlus(date.slice(0, 7), offset ?? 0) : null;
}
