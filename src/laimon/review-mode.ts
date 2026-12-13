/**
 * Review mode of a contract draft (browser-safe, pure): how sure Laimon was about each field, the
 * counts the banner and the bottom bar show, and the link that opens the stored PDF at a page.
 * Nothing here decides a business rule: the server validates and creates on confirm.
 */
import type { DraftFields, ExtractedField } from './kinds';

/** A value read with at least this confidence is "read"; below it the person is asked to check it. */
export const HIGH_CONFIDENCE = 0.85;

export type SourceStatus = 'read' | 'check' | 'missing';

/**
 * `read`: Laimon found the value and was sure; `check`: it found it but was unsure (or the caller
 * knows the value is ambiguous); `missing`: no value (null, empty or blank) or no such field.
 */
export function sourceStatus(
  field: ExtractedField | null | undefined,
  options: { ambiguous?: boolean } = {}
): SourceStatus {
  if (!field || field.value === null || field.value.trim() === '') return 'missing';
  if (options.ambiguous) return 'check';
  return field.confidence >= HIGH_CONFIDENCE ? 'read' : 'check';
}

export interface SourceCounts {
  read: number;
  check: number;
  missing: number;
}

/** How many of the named fields (all of `fields` by default) are read, to check or not in the PDF. */
export function sourceCounts(fields: DraftFields, names?: readonly string[]): SourceCounts {
  const counts: SourceCounts = { read: 0, check: 0, missing: 0 };
  for (const name of names ?? Object.keys(fields)) counts[sourceStatus(fields[name])] += 1;
  return counts;
}

/** The chip text of a field: "Laimon · 97%", "Check · 72%" or "Not in PDF". */
export function chipText(status: SourceStatus, field: ExtractedField | null | undefined): string {
  if (status === 'missing') return 'Not in PDF';
  const percent = Math.round((field?.confidence ?? 0) * 100);
  return `${status === 'read' ? 'Laimon' : 'Check'} · ${percent}%`;
}

/** The glyph that goes with the chip (so the state never rests on colour alone). */
export const chipGlyph: Record<SourceStatus, string> = { read: '✓', check: '!', missing: '–' };

function validPage(page: number | null | undefined): page is number {
  return typeof page === 'number' && Number.isInteger(page) && page > 0;
}

/** The stored PDF of a draft, at a page when one is given (`#page=N`). */
export function pageLink(draftId: string, page?: number | null): string {
  const base = `/api/laimon/drafts/${encodeURIComponent(draftId)}/file`;
  return validPage(page) ? `${base}#page=${page}` : base;
}

/** "page 3", or "Searched all pages" when the reading has no page. */
export function pageText(page?: number | null): string {
  return validPage(page) ? `page ${page}` : 'Searched all pages';
}

/**
 * The form field -> the draft fields it can start from, the first one that has a value winning. A
 * form field with no entry (fixed costs, freight ...) has no source chip: Laimon was never asked for
 * it. The three repeatable blocks are named by their block.
 */
export const contractSources: Record<string, readonly string[]> = {
  partnerId: ['vendor'],
  ourReference: ['ourReference'],
  externalNumber: ['theirReference', 'contractNumber'],
  startDate: ['startDate', 'contractDate'],
  endDate: ['endDate', 'deliveryPeriod'],
  deliveryDate: ['deliveryDate', 'deliveryPeriod'],
  expectedDeliveryMonth: ['expectedDeliveryMonth'],
  expectedShipmentMonth: ['expectedShipmentMonth'],
  contractType: ['contractType'],
  currency: ['currency'],
  incoterm: ['incoterm'],
  incotermPlace: ['incotermPlace'],
  originCountry: ['originCountry'],
  provisionalPct: ['provisionalPct'],
  paymentDaysProvisional: ['paymentDaysProvisional'],
  paymentDaysFinal: ['paymentDaysFinal'],
  materialId: ['material'],
  quantity: ['quantity'],
  unit: ['quantity'],
  quantityBasis: ['quantityBasis'],
  quantityBasisElement: ['quantityBasisElement'],
  tolerancePct: ['tolerancePct'],
  toleranceOption: ['toleranceOption'],
  charges: ['charges'],
  pricing: ['pricingLines', 'priceBasis'],
  analysis: ['contractualAnalysis'],
  penalties: ['penalties'],
};

/** The draft field (name and reading) a form field or block starts from; the first candidate when none has a value. */
export function sourceOf(
  fields: DraftFields,
  formName: string
): { name: string; field: ExtractedField | undefined } | null {
  const names = contractSources[formName];
  if (!names || names.length === 0) return null;
  const name = names.find((n) => sourceStatus(fields[n]) !== 'missing') ?? names[0]!;
  return { name, field: fields[name] };
}

/** The required form fields (name -> label) the person must fill in before the contract can be saved. */
export const requiredContractFields: Record<string, string> = {
  partnerId: 'Vendor',
  startDate: 'Start date',
  endDate: 'End date',
  currency: 'Currency',
  materialId: 'Material',
  quantity: 'Quantity',
  unit: 'Unit',
};

/** The labels of the required fields that have nothing in them. */
export function emptyRequired(form: FormData): string[] {
  return Object.entries(requiredContractFields)
    .filter(([name]) => {
      const raw = form.get(name);
      return typeof raw !== 'string' || raw.trim() === '';
    })
    .map(([, label]) => label);
}

/** The sentence of the bottom bar. */
export function summaryText(toCheck: number, toFill: number): string {
  if (toCheck === 0 && toFill === 0) return 'Ready to save';
  const parts: string[] = [];
  if (toCheck > 0) parts.push(`${toCheck} ${toCheck === 1 ? 'field' : 'fields'} to check`);
  if (toFill > 0) parts.push(`${toFill} to fill in`);
  return `${parts.join(' and ')} before saving`;
}

/**
 * The cards of the review screen. A card has one source pill (top right) that stands for the form
 * fields on it: `names` are keys of `contractSources`, `printed` are draft fields whose printed clause is
 * shown only in the Source panel, never on the page.
 */
export interface CardDef {
  label: string;
  names: readonly string[];
  printed?: readonly string[];
}

export const CARD_PREFIX = 'card:';

export const cardDefs: Record<string, CardDef> = {
  'card:parties': {
    label: 'Parties and references',
    names: ['partnerId', 'ourReference', 'externalNumber'],
  },
  'card:dates': {
    label: 'Dates',
    names: [
      'startDate',
      'endDate',
      'deliveryDate',
      'expectedDeliveryMonth',
      'expectedShipmentMonth',
    ],
  },
  'card:terms': {
    label: 'Commercial terms',
    names: [
      'contractType',
      'currency',
      'provisionalPct',
      'paymentDaysProvisional',
      'paymentDaysFinal',
    ],
    // the payment terms clause is only in the Source panel, never on the page
    printed: ['paymentTerms'],
  },
  'card:item': {
    label: 'Item',
    names: [
      'materialId',
      'quantity',
      'unit',
      'quantityBasis',
      'quantityBasisElement',
      'tolerancePct',
      'toleranceOption',
    ],
  },
  'card:quality': { label: 'Contractual analysis', names: ['analysis'] },
  'card:charges': { label: 'Charges', names: ['charges'] },
  'card:penalties': { label: 'Impurity penalties', names: ['penalties'] },
  // Laimon is not asked to read fixed costs or freight, so this pill says "Not in PDF"
  'card:costs': { label: 'Fixed costs and other pricing conditions', names: [] },
};

/** The definition of a card by its key; a metal's pricing card is `card:pricing:<metal>`. */
export function cardDef(key: string): CardDef | undefined {
  const pricing = 'card:pricing:';
  if (key.startsWith(pricing)) {
    return {
      label: `${key.slice(pricing.length)} pricing`,
      names: ['pricing'],
      printed: ['priceBasis'],
    };
  }
  return cardDefs[key];
}

export function isCard(key: string | null | undefined): key is string {
  return typeof key === 'string' && key.startsWith(CARD_PREFIX);
}

export interface CardSummary {
  status: SourceStatus;
  /** The average confidence (0 to 1) of the values that were read; null when none was. */
  confidence: number | null;
}

/**
 * One pill for a card: `check` when any of its fields is to check, `missing` when none has a value,
 * else `read`; the confidence is the average of the draft fields behind it that have a value (a draft
 * field that feeds several form fields counts once).
 */
export function cardSummary(
  fields: DraftFields,
  names: readonly string[],
  statusOf: (formName: string) => SourceStatus
): CardSummary {
  const statuses = names.map(statusOf);
  const distinct = new Set<string>();
  for (const name of names) {
    const source = sourceOf(fields, name);
    if (source && sourceStatus(source.field) !== 'missing') distinct.add(source.name);
  }
  const confidences = [...distinct].map((n) => fields[n]?.confidence ?? 0);
  const confidence =
    confidences.length === 0 ? null : confidences.reduce((a, b) => a + b, 0) / confidences.length;
  const status: SourceStatus =
    statuses.length === 0 || statuses.every((s) => s === 'missing')
      ? 'missing'
      : statuses.some((s) => s === 'check')
        ? 'check'
        : 'read';
  return { status, confidence };
}

/** The pill text of a card: "Laimon · 94%", "Check · 72%" or "Not in PDF". */
export function pillText(summary: CardSummary): string {
  if (summary.status === 'missing' || summary.confidence === null) return 'Not in PDF';
  const percent = Math.round(summary.confidence * 100);
  return `${summary.status === 'read' ? 'Laimon' : 'Check'} · ${percent}%`;
}
