/**
 * The confirm forms of the draft page (browser-safe): what each form shows first, from the printed
 * text of the draft, and the JSON body the confirm API takes from what the user left in the form.
 * Nothing here decides a business rule: the server validates and creates (src/laimon/confirm.server.ts).
 */
import { parseCoaLots } from '../quality/coa-lots';
import type { DraftFields } from './kinds';

export const documentKinds = [
  'purchase_contract',
  'proforma_invoice',
  'final_invoice',
  'certificate_of_inspection',
  'certificate_of_analysis',
] as const;
export type DocumentKind = (typeof documentKinds)[number];

export function isDocumentKind(kind: string): kind is DocumentKind {
  return (documentKinds as readonly string[]).includes(kind);
}

/** The number rows the forms offer for metal lines, pricing conditions and the like. */
export const LINE_ROWS = 3;

const NUMBER = /^-?\d+(\.\d+)?$/;

/** "1,234.56" -> "1234.56", "46 %" -> "46". Text that is not a plain number is returned as it is. */
export function plainNumber(text: string | null | undefined): string {
  const raw = (text ?? '').trim();
  if (!raw) return '';
  const cleaned = raw.replace(/,(?=\d{3}(\D|$))/g, '').replace(/\s*%$/, '');
  return NUMBER.test(cleaned) ? cleaned : raw;
}

/** The ISO dates (YYYY-MM-DD) in a printed text, in order. */
export function isoDates(text: string | null | undefined): string[] {
  return (text ?? '').match(/\d{4}-\d{2}-\d{2}/g) ?? [];
}

const UNIT_WORDS: Record<string, string> = {
  kg: 'kg',
  kgs: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  mt: 'mt',
  t: 'mt',
  tonne: 'mt',
  tonnes: 'mt',
  ton: 'mt',
  tons: 'mt',
};

/** "1,643,518.52 kg" -> { quantity: "1643518.52", unit: "kg" }; what it cannot read stays as text. */
export function parseQuantity(text: string | null | undefined): { quantity: string; unit: string } {
  const raw = (text ?? '').trim();
  const match = /^([\d.,\s]+?)\s*([A-Za-z]+)?\.?$/.exec(raw);
  if (!match) return { quantity: raw, unit: '' };
  return {
    quantity: plainNumber(match[1]),
    unit: UNIT_WORDS[(match[2] ?? '').toLowerCase()] ?? '',
  };
}

const normalised = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** The option whose name is the printed one (ignoring case and punctuation), or the only one that contains it. */
export function pickByName<T>(
  options: readonly T[],
  printed: string | null | undefined,
  nameOf: (option: T) => string
): T | null {
  const wanted = normalised(printed ?? '');
  if (!wanted) return null;
  const exact = options.filter((o) => normalised(nameOf(o)) === wanted);
  if (exact.length === 1) return exact[0]!;
  const partial = options.filter((o) => {
    const name = normalised(nameOf(o));
    return name.includes(wanted) || wanted.includes(name);
  });
  return partial.length === 1 ? partial[0]! : null;
}

const value = (fields: DraftFields, name: string): string => fields[name]?.value?.trim() ?? '';
const date = (text: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '');
const currency = (text: string): string => (/^[A-Za-z]{3}$/.test(text) ? text.toUpperCase() : '');

/** What a form field starts with: the draft's value as the user can edit it. */
export type Prefill = Record<string, string>;

/** The first values of the form of a kind, from what Laimon (or Claude) read. */
export function prefillFor(kind: DocumentKind, fields: DraftFields): Prefill {
  switch (kind) {
    case 'purchase_contract': {
      const { quantity, unit } = parseQuantity(value(fields, 'quantity'));
      const delivery = isoDates(value(fields, 'deliveryPeriod'));
      const pricing = isoDates(value(fields, 'pricingPeriod'));
      return {
        externalNumber: value(fields, 'contractNumber'),
        startDate: date(value(fields, 'contractDate')),
        endDate: delivery.at(-1) ?? pricing.at(-1) ?? '',
        deliveryDate: delivery[0] ?? '',
        currency: currency(value(fields, 'currency')),
        quantity,
        unit,
      };
    }
    case 'proforma_invoice':
      return {
        externalNumber: value(fields, 'invoiceNumber'),
        invoiceDate: date(value(fields, 'invoiceDate')),
        currency: currency(value(fields, 'currency')),
        invoicedPct: plainNumber(value(fields, 'advancePercent')),
      };
    case 'final_invoice':
      return {
        externalNumber: value(fields, 'invoiceNumber'),
        invoiceDate: '',
        currency: currency(value(fields, 'currency')),
        // The price per tonne is the metal price of the first line; the metal is the user's to name.
        metalPrice: plainNumber(value(fields, 'pricePerTonne')),
      };
    case 'certificate_of_inspection':
      return {
        certificateNumber: value(fields, 'certificateNumber'),
        inspectionNumber: value(fields, 'inspectionNumber'),
      };
    case 'certificate_of_analysis':
      return {
        certificateNumber: value(fields, 'certificateNumber'),
        inspectionNumber: value(fields, 'inspectionNumber'),
        lots: value(fields, 'lots'),
      };
  }
}

function text(form: FormData, name: string): string {
  const raw = form.get(name);
  return typeof raw === 'string' ? raw.trim() : '';
}

/** A field the API wants left out when empty. */
function optional(form: FormData, name: string): string | undefined {
  return text(form, name) || undefined;
}

/** The form positions of the rows `<prefix>.<n>.<field>` that have at least one field filled. */
function filledRows(form: FormData, prefix: string, fields: string[]): number[] {
  const out: number[] = [];
  for (let n = 0; n < LINE_ROWS; n++) {
    if (fields.some((field) => text(form, `${prefix}.${n}.${field}`))) out.push(n);
  }
  return out;
}

/** Rows `<prefix>.<n>.<field>` of the form that have at least one field filled. */
function rows(form: FormData, prefix: string, fields: string[]): Record<string, string>[] {
  return filledRows(form, prefix, fields).map((n) => {
    const row: Record<string, string> = {};
    for (const field of fields) row[field] = text(form, `${prefix}.${n}.${field}`);
    return row;
  });
}

const PRICING_FIELDS = ['metalReferenceId', 'payablePct', 'qpRule', 'qpN', 'qpOffset', 'qpMonth'];
const LINE_FIELDS = ['element', 'assayPct', 'payablePct', 'metalPrice'];

/**
 * The server's errors keyed as the form names its fields. Blank rows are left out of the body, so the
 * server counts rows without them (`lines.1` may be the form's third row): put each row error back on
 * the row the user typed in. Other errors pass unchanged.
 */
export function formErrors(
  kind: DocumentKind,
  form: FormData,
  errors: Partial<Record<string, string>>
): Partial<Record<string, string>> {
  const groups: { bodyPrefix: string; positions: number[] }[] =
    kind === 'purchase_contract'
      ? [{ bodyPrefix: 'items.0.pricing', positions: filledRows(form, 'pricing', PRICING_FIELDS) }]
      : kind === 'proforma_invoice' || kind === 'final_invoice'
        ? [{ bodyPrefix: 'lines', positions: filledRows(form, 'line', LINE_FIELDS) }]
        : [];
  const out: Partial<Record<string, string>> = {};
  for (const [key, message] of Object.entries(errors)) {
    let mapped = key;
    for (const { bodyPrefix, positions } of groups) {
      const match = new RegExp(`^${bodyPrefix.replace(/\./g, '\\.')}\\.(\\d+)(\\..*)?$`).exec(key);
      const position = match ? positions[Number(match[1])] : undefined;
      if (match && position !== undefined) mapped = `${bodyPrefix}.${position}${match[2] ?? ''}`;
    }
    out[mapped] = message;
  }
  return out;
}

const omitUndefined = (body: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));

/** The lots of a certificate of analysis typed one per line, as the API takes them; unreadable lines are named. */
export function lotsFromText(textValue: string): {
  lots: { lotNo: number; elements: { element: string; percentage: string }[] }[];
  unreadable: string[];
} {
  return parseCoaLots(textValue);
}

/** The confirm API's JSON body from the form. A problem only the browser can see comes back as `errors`. */
export function confirmBody(
  kind: DocumentKind,
  form: FormData
): { ok: true; body: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  switch (kind) {
    case 'purchase_contract':
      return {
        ok: true,
        body: omitUndefined({
          partnerId: text(form, 'partnerId'),
          externalNumber: optional(form, 'externalNumber'),
          counterpartyReference: optional(form, 'counterpartyReference'),
          startDate: text(form, 'startDate'),
          endDate: text(form, 'endDate'),
          currency: text(form, 'currency'),
          provisionalPct: optional(form, 'provisionalPct'),
          deliveryDate: optional(form, 'deliveryDate'),
          fixedCosts: optional(form, 'fixedCosts'),
          freightReimbursement: optional(form, 'freightReimbursement'),
          postingDate: text(form, 'postingDate'),
          items: [
            omitUndefined({
              materialId: text(form, 'materialId'),
              quantity: text(form, 'quantity'),
              unit: text(form, 'unit'),
              tolerancePct: optional(form, 'tolerancePct'),
              pricing: rows(form, 'pricing', PRICING_FIELDS).map((p) =>
                omitUndefined({
                  metalReferenceId: p.metalReferenceId,
                  payablePct: p.payablePct,
                  qpRule: p.qpRule,
                  qpN: p.qpN ? Number(p.qpN) : undefined,
                  qpOffset: p.qpOffset ? Number(p.qpOffset) : undefined,
                  qpMonth: p.qpMonth || undefined,
                })
              ),
            }),
          ],
        }),
      };
    case 'proforma_invoice':
    case 'final_invoice':
      return {
        ok: true,
        body: omitUndefined({
          contractId: text(form, 'contractId'),
          deliveryId: optional(form, 'deliveryId'),
          settlesInvoiceId:
            kind === 'final_invoice' ? optional(form, 'settlesInvoiceId') : undefined,
          externalNumber: optional(form, 'externalNumber'),
          invoiceDate: text(form, 'invoiceDate'),
          currency: optional(form, 'currency'),
          nww: optional(form, 'nww'),
          ndw: optional(form, 'ndw'),
          invoicedPct: kind === 'proforma_invoice' ? optional(form, 'invoicedPct') : undefined,
          fixedCosts: optional(form, 'fixedCosts'),
          freightReimbursement: optional(form, 'freightReimbursement'),
          postingDate: text(form, 'postingDate'),
          lines: rows(form, 'line', LINE_FIELDS),
        }),
      };
    case 'certificate_of_inspection':
    case 'certificate_of_analysis': {
      const body: Record<string, unknown> = omitUndefined({
        deliveryId: text(form, 'deliveryId'),
        certificateNumber: text(form, 'certificateNumber'),
        inspectionNumber: optional(form, 'inspectionNumber'),
        issuer: text(form, 'issuer'),
        issuedDate: text(form, 'issuedDate'),
        inspectionDate: optional(form, 'inspectionDate'),
        postingDate: text(form, 'postingDate'),
      });
      if (kind === 'certificate_of_analysis') {
        body.stageId = optional(form, 'stageId');
        const read = lotsFromText(text(form, 'lots'));
        if (read.unreadable.length > 0) {
          return {
            ok: false,
            errors: {
              lots: `Cannot read: ${read.unreadable.join(' | ')}. Write one lot per line, like "Lot 01: Ni 38.26%; Co 2.39%".`,
            },
          };
        }
        if (read.lots.length > 0) body.lots = read.lots;
      }
      return { ok: true, body: omitUndefined(body) };
    }
  }
}
