/**
 * Shipment references of a delivery (story 6b1e8e06): the B/L number and date, the vessel or conveyance,
 * the shipment number and the place of loading. All optional (unknown is null). They are the shared key
 * between a delivery and the invoices that cover it: the provisional and final invoice kinds read the same
 * references when the invoice prints them, and confirming an invoice draft proposes the delivery of the
 * contract whose reference matches.
 *
 * Matching (`matchShipment`): the B/L number, the shipment number and the vessel are compared, exactly
 * after trimming and ignoring case (`sameReference`); spaces, dashes and other characters inside are NOT
 * normalised ("GLN 123" is not "GLN-123"). The B/L date and the place of loading are stored and shown but
 * never matched on: many shipments share a port, and a date alone names no shipment.
 *
 * Browser-safe and pure.
 */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates.js';

export const SHIPMENT_REFERENCE_FIELDS = [
  'blNumber',
  'blDate',
  'vessel',
  'shipmentNumber',
  'placeOfLoading',
] as const;
export type ShipmentReferenceField = (typeof SHIPMENT_REFERENCE_FIELDS)[number];

export type ShipmentReferences = Record<ShipmentReferenceField, string | null>;

export const NO_SHIPMENT_REFERENCES: ShipmentReferences = {
  blNumber: null,
  blDate: null,
  vessel: null,
  shipmentNumber: null,
  placeOfLoading: null,
};

/** What a person reads on the delivery page and in a proposal's reason. */
export const SHIPMENT_REFERENCE_LABELS: Record<ShipmentReferenceField, string> = {
  blNumber: 'B/L number',
  blDate: 'B/L date',
  vessel: 'Vessel or conveyance',
  shipmentNumber: 'Shipment number',
  placeOfLoading: 'Place of loading',
};

/** The references that identify a shipment and are matched on, strongest first. */
export const MATCHED_REFERENCE_FIELDS = ['blNumber', 'shipmentNumber', 'vessel'] as const;
export type MatchedReferenceField = (typeof MATCHED_REFERENCE_FIELDS)[number];

/** The longest reference accepted (a vessel name, a port with its country). */
export const MAX_REFERENCE_LENGTH = 100;

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const optionalText = z
  .preprocess(
    blankToNull,
    z
      .string()
      .trim()
      .max(MAX_REFERENCE_LENGTH, `At most ${MAX_REFERENCE_LENGTH} characters`)
      .nullable()
  )
  .optional()
  .transform((v) => v ?? null);

/** The reference fields of a delivery input, all optional: left out or empty is unknown (null). */
export const shipmentReferenceFields = {
  blNumber: optionalText,
  blDate: z
    .preprocess(blankToNull, z.string().trim().nullable())
    .optional()
    .transform((v) => v ?? null)
    .refine((v) => v === null || isIsoDate(v), 'Enter a valid date (YYYY-MM-DD)'),
  vessel: optionalText,
  shipmentNumber: optionalText,
  placeOfLoading: optionalText,
};

/** The references on their own (`PUT /api/deliveries/:id/references`): a field left out becomes null. */
export const shipmentReferencesInput = z.object(shipmentReferenceFields);
export type ShipmentReferencesInput = z.input<typeof shipmentReferencesInput>;

/** The references of a parsed input, in the stored shape. */
export function referencesOf(input: Partial<Record<ShipmentReferenceField, string | null>>) {
  return Object.fromEntries(
    SHIPMENT_REFERENCE_FIELDS.map((f) => [f, input[f] ?? null])
  ) as ShipmentReferences;
}

/** Whether any reference is known. */
export function hasReferences(r: ShipmentReferences): boolean {
  return SHIPMENT_REFERENCE_FIELDS.some((f) => r[f] !== null);
}

/** Exactly the same reference after trimming, ignoring case; an empty side never matches. */
export function sameReference(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = a?.trim().toUpperCase();
  const y = b?.trim().toUpperCase();
  return Boolean(x) && x === y;
}

/** One reference printed on a document that is matched on. */
export interface PrintedReference {
  field: MatchedReferenceField;
  label: string;
  value: string;
}

/** A delivery that shares at least one printed reference, and which ones. */
export interface ShipmentCandidate {
  deliveryId: string;
  deliveryNumber: string;
  fields: PrintedReference[];
}

/**
 * How the references printed on a document met the open deliveries of the contract: what was printed and
 * every delivery that shares one of them. One candidate is proposed; none or several leave the choice to
 * the person.
 */
export interface ShipmentMatch {
  printed: PrintedReference[];
  candidates: ShipmentCandidate[];
}

/** The matched-on references a document prints (empty when it prints none of them). */
export function printedReferences(
  refs: Partial<Record<ShipmentReferenceField, string | null>> | null | undefined
): PrintedReference[] {
  if (!refs) return [];
  return MATCHED_REFERENCE_FIELDS.flatMap((field) => {
    const value = refs[field]?.trim();
    return value ? [{ field, label: SHIPMENT_REFERENCE_LABELS[field], value }] : [];
  });
}

/** Every delivery that shares a printed reference, in the order given, with the fields that matched. */
export function matchShipment(
  printed: PrintedReference[],
  deliveries: { id: string; number: string; references?: ShipmentReferences | null }[]
): ShipmentMatch {
  const candidates = deliveries.flatMap((d) => {
    const fields = printed.filter((p) => sameReference(p.value, d.references?.[p.field]));
    return fields.length > 0 ? [{ deliveryId: d.id, deliveryNumber: d.number, fields }] : [];
  });
  return { printed, candidates };
}

/** "B/L number GLN-123 and vessel MV Ocean" */
export function referencesText(fields: PrintedReference[]): string {
  const phrase = (label: string) => (label.startsWith('B/L') ? label : label.toLowerCase());
  const parts = fields.map((f) => `${phrase(f.label)} ${f.value}`);
  return parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** What the person reads next to the delivery choice of an invoice confirm form. */
export function shipmentMatchText(match: ShipmentMatch, proposedDeliveryId: string | null): string {
  const [only] = match.candidates;
  if (match.candidates.length === 1 && only && only.deliveryId === proposedDeliveryId) {
    return `Proposed: delivery ${only.deliveryNumber}, because its ${referencesText(only.fields)} ${
      only.fields.length === 1 ? 'matches' : 'match'
    } the invoice.`;
  }
  if (match.candidates.length > 1) {
    return `The invoice's ${referencesText(match.printed)} ${
      match.printed.length === 1 ? 'matches' : 'match'
    } several deliveries (${match.candidates
      .map((c) => `${c.deliveryNumber}: ${c.fields.map((f) => f.label).join(', ')}`)
      .join('; ')}). Choose the one it covers.`;
  }
  return `No open delivery of this contract has the invoice's ${referencesText(match.printed)}. Choose the delivery it covers, or create one.`;
}

/** The references as a JSON body from a delivery form (empty becomes null on the server). */
export function referencesBody(form: FormData): Record<ShipmentReferenceField, string> {
  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v.trim() : '';
  };
  return Object.fromEntries(SHIPMENT_REFERENCE_FIELDS.map((f) => [f, text(f)])) as Record<
    ShipmentReferenceField,
    string
  >;
}

/** The labels of the invoice kinds' draft fields that hold the printed references (same names). */
export const SHIPMENT_REFERENCE_DRAFT_FIELDS: Record<ShipmentReferenceField, string> = {
  blNumber: 'B/L (bill of lading) number',
  blDate: 'B/L date (YYYY-MM-DD)',
  vessel: 'Vessel or conveyance name',
  shipmentNumber: 'Shipment number',
  placeOfLoading: 'Place (port) of loading',
};

/** How the invoice kinds read them (returned by list_document_kinds). */
export const SHIPMENT_REFERENCE_READING_RULES =
  'Shipment references, each only when the invoice prints it, else null: blNumber is the bill of lading (B/L) number exactly as printed; blDate the B/L date as YYYY-MM-DD; vessel the vessel, ship or other conveyance name as printed (e.g. "MV Ocean Pearl"; a container or truck number only when no vessel is printed); shipmentNumber the shipment number or shipment reference as printed; placeOfLoading the port or place of loading as printed. Copy them as printed: never build one from another field.';

/** The references a draft read (null when a field is missing or empty). */
export function referencesFromDraftFields(
  fields: Record<string, { value: string | null } | undefined>
): ShipmentReferences {
  return Object.fromEntries(
    SHIPMENT_REFERENCE_FIELDS.map((f) => [f, fields[f]?.value?.trim() || null])
  ) as ShipmentReferences;
}

/** A read B/L date that is not YYYY-MM-DD, worded for the draft; null when fine or empty. */
export function blDateProblem(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v && !isIsoDate(v) ? `blDate: "${v}" is not a date as YYYY-MM-DD` : null;
}
