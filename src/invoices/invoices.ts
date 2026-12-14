/** Invoices as the browser needs them too (data access: invoices.server.ts). */
import { z } from 'zod';
import { isCurrencyCode } from '../currencies/currencies.js';
import { isIsoDate } from '../posting/dates.js';
import { decimalString } from '../units/decimal.js';
import { unitSchema } from '../units/units.js';
import type { Direction } from '../contracts/contracts.js';
import {
  chargeBases,
  chargeDirections,
  type ChargeBasis,
  type ChargeDirection,
} from '../contracts/charges.js';

export const invoiceKinds = ['provisional', 'final'] as const;
export type InvoiceKind = (typeof invoiceKinds)[number];
export const invoiceKindLabels: Record<InvoiceKind, string> = {
  provisional: 'Provisional invoice',
  final: 'Final invoice',
};

const percentage = decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
  message: 'Enter a percentage between 0 and 100',
});
const nonNegative = decimalString.refine((v) => Number(v) >= 0, {
  message: 'Enter a number of 0 or more',
});
const optionalId = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const invoiceLineInput = z.object({
  element: z.string().trim().min(1).max(10),
  assayPct: percentage,
  payablePct: percentage,
  /** Metal price per mt in the invoice currency. */
  metalPrice: nonNegative,
});

export const invoiceChargeInput = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .transform((v) => v.toUpperCase()),
  /** The unit cost per unit of the basis, a positive number. */
  amountPerWmt: nonNegative,
  /** Left out: the contract's basis for that code, else per WMT. */
  unitBasis: z.enum(chargeBases).optional(),
  /** Left out: the contract's direction for that code, else deducted. */
  direction: z.enum(chargeDirections).optional(),
  element: z
    .union([z.string().trim().max(10), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});

/**
 * An invoice as entered. Left out: the weights (the lots of the delivery, or of the contract), the
 * currency, the charges per WMT, fixed costs and freight (the contract's) and, for a provisional
 * invoice, the invoiced % (the contract's provisional %).
 */
export const invoiceInput = z
  .object({
    contractId: z.string().trim().min(1, 'Choose a contract'),
    deliveryId: optionalId,
    kind: z.enum(invoiceKinds),
    /** A final invoice: the provisional invoice it settles (its payment is deducted). */
    settlesInvoiceId: optionalId,
    externalNumber: z
      .union([z.string().trim().max(60), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    invoiceDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine(isCurrencyCode, 'Choose a currency from the list')
      .optional(),
    nww: decimalString.optional(),
    ndw: decimalString.optional(),
    unit: unitSchema.optional().default('kg'),
    lines: z.array(invoiceLineInput).min(1, 'An invoice needs at least one metal line').max(20),
    charges: z.array(invoiceChargeInput).max(20).optional(),
    fixedCosts: nonNegative.optional(),
    freightReimbursement: nonNegative.optional(),
    invoicedPct: percentage.optional(),
  })
  .superRefine((inv, ctx) => {
    const elements = inv.lines.map((l) => l.element);
    if (new Set(elements).size !== elements.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Each metal once per invoice' });
    }
    const codes = (inv.charges ?? []).map((c) => c.code);
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({ code: 'custom', path: ['charges'], message: 'Each charge code once' });
    }
    if (inv.settlesInvoiceId && inv.kind !== 'final') {
      ctx.addIssue({
        code: 'custom',
        path: ['settlesInvoiceId'],
        message: 'Only a final invoice settles a provisional invoice',
      });
    }
    if ((inv.nww === undefined) !== (inv.ndw === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [inv.nww === undefined ? 'nww' : 'ndw'],
        message: 'Enter both the wet and the dry weight, or neither',
      });
    }
  });
export type InvoiceInput = z.input<typeof invoiceInput>;

export interface InvoiceLine {
  element: string;
  assayPct: string;
  containedKg: string;
  payablePct: string;
  payableKg: string;
  metalPrice: string;
  amount: string;
}

export interface InvoiceCharge {
  code: string;
  amountPerWmt: string;
  unitBasis: ChargeBasis;
  /** Deducted from or added to the invoice; `amount` is always the positive size of the charge. */
  direction: ChargeDirection;
  element: string | null;
  amount: string;
}

export interface InvoiceSummary {
  id: string;
  contractId: string;
  contractNumber: string;
  direction: Direction;
  deliveryId: string | null;
  deliveryNumber: string | null;
  number: string;
  externalNumber: string | null;
  /** A final invoice: the provisional invoice it settles. */
  settlesInvoiceId: string | null;
  kind: InvoiceKind;
  invoiceDate: string;
  currency: string;
  total: string;
  amountDue: string;
  systemDate: string;
  postingDate: string;
}

/** A weight line as the invoice prints it (container type, unit, wet weight). */
export interface PrintedWeightLine {
  containerType: string;
  unit: string;
  wetWeight: string;
}

/** A contained metal as printed (grade %, quantity in the printed unit: MT, lb ...). */
export interface PrintedContainedMetal {
  element: string;
  gradePct: string;
  quantity: string;
  unit: string;
}

/** A metal price line as printed (price unit as printed: $/MT, $/lb). */
export interface PrintedPriceLine {
  metal: string;
  priceUnit: string;
  unitPrice: string;
  payablePct: string;
  payableAmount: string;
}

/** A charge line as printed: the amount signed as printed (deducted is negative), none when on the final invoice. */
export interface PrintedCharge {
  code: string;
  name: string;
  unitBasis: string | null;
  rate: string | null;
  amount: string | null;
  onFinal: boolean;
}

/**
 * What a provisional invoice confirmed from a draft prints, stored as printed (story 6b1d7e71): its header,
 * weights and money lines. Every figure is the document's own text as a decimal (scale kept); nothing here
 * is recalculated. Absent (null) on an invoice whose figures F9 computed.
 */
export interface PrintedInvoice {
  pricingMonth: string | null;
  seller: string | null;
  billTo: string | null;
  attention: string | null;
  material: string | null;
  countryOfOrigin: string | null;
  incoterm: string | null;
  contractReference: string | null;
  contractReferenceLabel: string | null;
  paymentReference: string | null;
  totalWmt: string | null;
  moisturePct: string | null;
  dmt: string | null;
  weightLines: PrintedWeightLine[];
  containedMetals: PrintedContainedMetal[];
  priceLines: PrintedPriceLine[];
  charges: PrintedCharge[];
}

export const dueDateSources = ['printed', 'payment_days'] as const;
export type DueDateSource = (typeof dueDateSources)[number];

export interface Invoice extends InvoiceSummary {
  /** When it is due: as printed, else invoice date + the contract's payment days; null when neither is known. */
  dueDate?: string | null;
  dueDateSource?: DueDateSource | null;
  /** The figures as the document prints them; null when the figures were computed (F9). */
  printed?: PrintedInvoice | null;
  /** Weights in kg. */
  nwwKg: string;
  ndwKg: string;
  fixedCosts: string;
  freightReimbursement: string;
  metalsTotal: string;
  chargesTotal: string;
  /**
   * The net of the contract's other pricing conditions (lump sums) the total was calculated with: the
   * amount deducted, negative when the additions are larger; 0 before they existed.
   */
  otherConditionsTotal?: string;
  invoicedPct: string;
  provisionalPaid: string;
  lines: InvoiceLine[];
  charges: InvoiceCharge[];
}
