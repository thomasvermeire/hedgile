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
 * The form field -> the draft field it starts from. A form field with no entry (provisional %,
 * fixed costs ...) has no source chip: Laimon was never asked for it.
 */
export const contractSources: Record<string, string> = {
  partnerId: 'vendor',
  externalNumber: 'contractNumber',
  startDate: 'contractDate',
  endDate: 'deliveryPeriod',
  deliveryDate: 'deliveryPeriod',
  currency: 'currency',
  materialId: 'material',
  quantity: 'quantity',
  unit: 'quantity',
  pricing: 'priceBasis',
};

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
