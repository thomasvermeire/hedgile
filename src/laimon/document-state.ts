/**
 * Where an uploaded document stands, and what its page offers next (browser-safe, pure). The document id
 * is the draft id, so the page follows the draft: unread -> copy the instruction for Claude; read -> review
 * the draft; read again -> review the changes; confirmed -> open what was created; discarded -> a label.
 */
import type { ReadingSource } from './readings';

export type DocumentState = 'unread' | 'read' | 'changed' | 'confirmed' | 'discarded';

/** What `GET /api/laimon/documents/:id` answers. */
export interface DocumentStatus {
  id: string;
  filename: string;
  /** The draft kind once read (`document` while unread). */
  kind: string;
  state: DocumentState;
  /** The latest reading: its version, when and by which source. Null while unread. */
  readingVersion: number | null;
  readAt: string | null;
  readSource: ReadingSource | null;
  /** The record created on confirm (contract, invoice, delivery or company); null otherwise. */
  objectId: string | null;
}

/** The facts of a draft the state is decided from. */
export interface DocumentFacts {
  kind: string;
  status: 'draft' | 'confirmed' | 'discarded';
  /** Latest reading version, null when there is none. */
  readingVersion: number | null;
  /** The latest reading changed at least one field against the one before it. */
  latestChangedFields: boolean;
}

export function documentStateOf(facts: DocumentFacts): DocumentState {
  if (facts.status === 'confirmed') return 'confirmed';
  if (facts.status === 'discarded') return 'discarded';
  if (facts.kind === 'document' || facts.readingVersion === null) return 'unread';
  if (facts.readingVersion > 1 && facts.latestChangedFields) return 'changed';
  return 'read';
}

const INVOICE_KINDS = new Set(['proforma_invoice', 'provisional_invoice', 'final_invoice']);
const CERTIFICATE_KINDS = new Set(['certificate_of_inspection', 'certificate_of_analysis']);

/** What the record of a kind is called on the buttons: contract, invoice, certificate or company. */
function recordName(kind: string): string {
  if (kind === 'purchase_contract' || kind === 'sales_contract') return 'contract';
  if (INVOICE_KINDS.has(kind)) return 'invoice';
  if (CERTIFICATE_KINDS.has(kind)) return 'certificate';
  if (kind === 'company') return 'company';
  return 'record';
}

/** The page of the record a confirmed draft created; null when it is not known. */
export function recordUrl(kind: string, objectId: string | null): string | null {
  if (!objectId) return null;
  const id = encodeURIComponent(objectId);
  if (kind === 'purchase_contract') return `/process/purchasing/contracts/${id}`;
  if (kind === 'sales_contract') return `/process/sales/contracts/${id}`;
  if (INVOICE_KINDS.has(kind)) return `/process/purchasing/invoices/${id}`;
  // A certificate is registered on a delivery; the certificates list is where it shows.
  if (CERTIFICATE_KINDS.has(kind)) return '/process/quality/certificates-of-analysis';
  if (kind === 'company') return `/master-data/companies/${id}`;
  return null;
}

export const draftUrl = (id: string) => `/laimon/drafts/${encodeURIComponent(id)}`;

/** The anchor of the old/new comparison on the draft page. */
export const COMPARE_ANCHOR = 'reading-compare';

/** The page's one action: copy the instruction, a link, or a label with no action. */
export type DocumentAction =
  | { type: 'copy'; label: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'label'; label: string };

export function documentAction(
  status: Pick<DocumentStatus, 'id' | 'kind' | 'state' | 'objectId'>
): DocumentAction {
  const name = recordName(status.kind);
  switch (status.state) {
    case 'unread':
      return { type: 'copy', label: 'Copy instruction for Claude' };
    case 'read':
      return {
        type: 'link',
        label: name === 'contract' ? 'Review contract' : 'Review draft',
        href: draftUrl(status.id),
      };
    case 'changed':
      return {
        type: 'link',
        label: 'Review changes',
        href: `${draftUrl(status.id)}#${COMPARE_ANCHOR}`,
      };
    case 'confirmed': {
      const href = recordUrl(status.kind, status.objectId);
      const label = `Open ${name}`;
      return href ? { type: 'link', label, href } : { type: 'label', label: 'Confirmed' };
    }
    case 'discarded':
      return { type: 'label', label: 'Draft discarded' };
  }
}

const SOURCE_NAMES: Record<ReadingSource, string> = {
  claude: 'Claude',
  laimon: 'Laimon',
  person: 'a person',
};

/** "Read by Claude · 14:05" in the browser's time zone; null while unread. */
export function readLine(
  status: Pick<DocumentStatus, 'readAt' | 'readSource'>,
  timeZone?: string
): string | null {
  if (!status.readAt || !status.readSource) return null;
  const at = new Date(status.readAt);
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  });
  return `Read by ${SOURCE_NAMES[status.readSource]} · ${time}`;
}

/** Whether the page keeps asking for news: everything but a closed draft. */
export const isSettled = (state: DocumentState) => state === 'confirmed' || state === 'discarded';

/** How often the open page asks for the document's state (AC: the button switches within 5 seconds). */
export const POLL_MS = 3000;
