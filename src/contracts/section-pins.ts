/**
 * The activity sections of a contract (the saved-only tabs outside the terms group) and which of
 * them the person keeps in the tab bar. Browser-safe and pure apart from the storage handed in; the pins are saved
 * per user in the browser (localStorage), not in the database, because they are a convenience.
 */
import { overviewTabs, type OverviewTabId } from './overview';

export const PINS_KEY = 'hedgile.contract.pins';

/**
 * The saved-only tabs that sit in the contract terms group, right after Pricing conditions and in
 * this order; they are never pinned and never in the "More" menu.
 */
export const termSectionOrder = ['pricing', 'hedging'] as const;
export type TermSectionId = (typeof termSectionOrder)[number];

export const termSections: { id: TermSectionId; label: string }[] = termSectionOrder.map((id) => ({
  id,
  label: overviewTabs.find((t) => t.id === id)?.label ?? id,
}));

export type SectionId = Exclude<OverviewTabId, TermSectionId>;

/** The sections in the order of the "More" menu and of the pinned tabs (owner's order, 12/12). */
export const sectionOrder: readonly SectionId[] = [
  'deliveries',
  'quality',
  'invoices',
  'documents',
  'waterfall',
];

export const DEFAULT_PINS: readonly SectionId[] = ['deliveries', 'invoices'];

export const sections: { id: SectionId; label: string }[] = sectionOrder.map((id) => ({
  id,
  label: overviewTabs.find((t) => t.id === id)?.label ?? id,
}));

export function isSectionId(value: unknown): value is SectionId {
  return sectionOrder.some((id) => id === value);
}

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

/** The saved pins; the defaults when nothing usable is saved. Unknown ids are dropped. */
export function readPins(storage: ReadStorage | null): SectionId[] {
  try {
    const saved = storage?.getItem(PINS_KEY);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed.filter(isSectionId);
    }
  } catch {
    // unreadable storage or a broken value: fall back to the defaults
  }
  return [...DEFAULT_PINS];
}

export function writePins(storage: WriteStorage | null, pins: readonly SectionId[]): void {
  try {
    storage?.setItem(PINS_KEY, JSON.stringify(pins));
  } catch {
    // a full or blocked storage only means the pins are not remembered
  }
}

export function togglePin(pins: readonly SectionId[], id: SectionId): SectionId[] {
  return pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
}

/** The pinned sections in menu order, whatever order they were pinned in. */
export function pinnedInOrder(pins: readonly SectionId[]): SectionId[] {
  return sectionOrder.filter((id) => pins.includes(id));
}

export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
