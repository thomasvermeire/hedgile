/**
 * A provisional invoice draft as the invoice it becomes (browser-safe, pure; story 6b1d7e71): the header,
 * weights and money lines read from the document, kept exactly as printed, the due date rule and the
 * declared figures a delivery takes from the invoice. Figures are decimal strings; the only arithmetic is
 * exact (the sums of printed amounts, WMT/DMT to kg, a date plus days), nothing is rounded or recalculated.
 */
import { chargeCodes } from './contract-draft';
import { parseContainedMetals, parseWeightLines, plainFigure } from './invoice-draft-weights';
import {
  amountText,
  parseChargeMoneyLines,
  parseMetalLines,
  percentText,
} from './invoice-draft-money';
import type { DraftFields } from './kinds';
import type { PrintedInvoice } from '../invoices/invoices';
import { add, amount, sub, toDecimalString, type Amount } from '../units/decimal';
import { convert } from '../units/units';

const DECIMAL = /^\d+(\.\d+)?$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const read = (fields: DraftFields, name: string): string | null =>
  fields[name]?.value?.trim() || null;

/** A plain printed figure ("1,826.87200" -> "1826.87200"), null when empty or not a number. */
const figure = (text: string | null): string | null => {
  if (text === null) return null;
  const plain = plainFigure(text);
  return DECIMAL.test(plain) ? plain : null;
};

/** The printed figures of a provisional invoice draft, with one problem per field that cannot be stored. */
export function printedInvoiceOf(fields: DraftFields): {
  printed: PrintedInvoice;
  totalValue: string | null;
  provisionalPct: string | null;
  provisionalAmountDue: string | null;
  problems: Record<string, string>;
} {
  const problems: Record<string, string> = {};
  const check = (name: string, text: string | null, value: string | null) => {
    if (text !== null && value === null) problems[name] = `"${text}" is not a number`;
    return value;
  };
  const weights = parseWeightLines(read(fields, 'weightLines'));
  const contained = parseContainedMetals(read(fields, 'containedMetals'));
  const metals = parseMetalLines(read(fields, 'metalLines'));
  const charges = parseChargeMoneyLines(read(fields, 'chargeLines'));
  for (const [name, parsed] of [
    ['weightLines', weights],
    ['containedMetals', contained],
    ['metalLines', metals],
    ['chargeLines', charges],
  ] as const) {
    if (parsed.unreadable.length > 0) problems[name] = parsed.unreadable.join(' ');
  }
  const codes = chargeCodes(charges.lines.map((c) => c.name));
  const totalValueText = read(fields, 'totalValue');
  const pctText = read(fields, 'provisionalPct');
  const dueText = read(fields, 'provisionalAmountDue');
  const printed: PrintedInvoice = {
    pricingMonth: read(fields, 'pricingMonth'),
    seller: read(fields, 'seller'),
    billTo: read(fields, 'billTo'),
    attention: read(fields, 'attention'),
    material: read(fields, 'material'),
    countryOfOrigin: read(fields, 'countryOfOrigin'),
    incoterm: read(fields, 'incoterm'),
    contractReference: read(fields, 'contractNumber'),
    contractReferenceLabel: read(fields, 'contractNumberLabel'),
    paymentReference: read(fields, 'paymentReference'),
    totalWmt: check('totalWmt', read(fields, 'totalWmt'), figure(read(fields, 'totalWmt'))),
    moisturePct: check(
      'moisturePct',
      read(fields, 'moisturePct'),
      figure(read(fields, 'moisturePct'))
    ),
    dmt: check('dmt', read(fields, 'dmt'), figure(read(fields, 'dmt'))),
    weightLines: weights.lines.map((l) => ({ ...l })),
    containedMetals: contained.lines.map((l) => ({ ...l })),
    priceLines: metals.lines.map((l) => ({
      metal: l.metal,
      priceUnit: l.priceUnit,
      unitPrice: l.unitPrice,
      payablePct: l.payablePct,
      payableAmount: l.payableAmount,
    })),
    charges: charges.lines.map((l, n) => ({
      code: codes[n] ?? `CHARGE${n + 1}`,
      name: l.name,
      unitBasis: l.unitBasis || null,
      rate: l.rate || null,
      amount: l.onFinal ? null : l.amount,
      onFinal: l.onFinal,
    })),
  };
  if (printed.moisturePct !== null && Number(printed.moisturePct) > 100) {
    problems.moisturePct = `${printed.moisturePct} is not a percentage`;
  }
  const elements = printed.containedMetals.map((m) => m.element);
  if (new Set(elements).size !== elements.length) {
    problems.containedMetals = 'Each element once';
  }
  const metalNames = printed.priceLines.map((m) => m.metal);
  if (new Set(metalNames).size !== metalNames.length) problems.metalLines = 'Each metal once';
  return {
    printed,
    totalValue: check('totalValue', totalValueText, amountText(totalValueText)),
    provisionalPct: check('provisionalPct', pctText, percentText(pctText)),
    provisionalAmountDue: check('provisionalAmountDue', dueText, amountText(dueText)),
    problems,
  };
}

/** An ISO date plus a number of days (UTC calendar days). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The due date of the invoice: as printed (or as the person corrected it); when none is given, the invoice
 * date plus the contract's payment days for the provisional invoice; null when neither is known.
 */
export function dueDateOf(
  given: string | null | undefined,
  invoiceDate: string,
  paymentDaysProvisional: number | null | undefined
): { dueDate: string | null; source: 'printed' | 'payment_days' | null } {
  const g = given?.trim() ?? '';
  if (ISO.test(g)) return { dueDate: g, source: 'printed' };
  if (paymentDaysProvisional != null && ISO.test(invoiceDate)) {
    return { dueDate: addDays(invoiceDate, paymentDaysProvisional), source: 'payment_days' };
  }
  return { dueDate: null, source: null };
}

const exact = (a: Amount): string => {
  const text = toDecimalString(a);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};

/** The printed weights in kg (WMT and DMT are metric tonnes), exact; null when not printed. */
export function weightsInKg(printed: PrintedInvoice): {
  nwwKg: string | null;
  ndwKg: string | null;
} {
  const kg = (mt: string | null) => (mt === null ? null : exact(convert(amount(mt), 'mt', 'kg')));
  return { nwwKg: kg(printed.totalWmt), ndwKg: kg(printed.dmt) };
}

/**
 * The sums of printed amounts the F9 columns hold: the metals (payable amounts) and the charges as the net
 * DEDUCTED (a printed -146149.76 deducts 146149.76; a line on the final invoice has no amount yet).
 */
export function printedTotals(printed: PrintedInvoice): {
  metalsTotal: string;
  chargesTotal: string;
} {
  const metals = printed.priceLines.reduce<Amount>(
    (sum, l) => add(sum, amount(l.payableAmount)),
    amount('0')
  );
  const charges = printed.charges.reduce<Amount>(
    (sum, c) => (c.amount === null ? sum : sub(sum, amount(c.amount))),
    amount('0')
  );
  return { metalsTotal: exact(metals), chargesTotal: exact(charges) };
}

/**
 * The declared figures a delivery takes from the invoice (source 'provisional invoice'): the total wet
 * weight in mt (WMT), the moisture and the grade of each contained metal, all as printed. Null parts are
 * what the invoice does not print.
 */
export function declaredFromInvoice(printed: PrintedInvoice): {
  declaredQuantity: string | null;
  declaredUnit: 'mt' | null;
  declaredSource: 'provisional_invoice';
  declaredH2oPct: string | null;
  declaredAssays: { element: string; percentage: string }[];
} {
  return {
    declaredQuantity:
      printed.totalWmt !== null && Number(printed.totalWmt) > 0 ? printed.totalWmt : null,
    declaredUnit: printed.totalWmt !== null && Number(printed.totalWmt) > 0 ? 'mt' : null,
    declaredSource: 'provisional_invoice',
    declaredH2oPct:
      printed.moisturePct !== null && Number(printed.moisturePct) < 100
        ? printed.moisturePct
        : null,
    declaredAssays: printed.containedMetals.map((m) => ({
      element: m.element,
      percentage: m.gradePct,
    })),
  };
}
