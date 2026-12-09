/**
 * The home page summary (GET /api/session/home): what the signed-in organisation sees on Home.
 * Browser-safe and pure: types, the paths the blocks link to, and the small display rules.
 */
import type { RecentChange } from '../access/changes';
import { formatDate } from '../ui/format';

export type Trend = 'up' | 'down' | 'same';

/** One row of the setup checklist: done when the organisation has at least one. */
export interface SetupStep {
  key: 'companies' | 'materials' | 'customers' | 'vendors' | 'contract' | 'document';
  label: string;
  done: boolean;
  /** How many exist (0 when not done). */
  count: number;
  /** Where to add it. */
  to: string;
}

export interface WaitingItem {
  key: 'drafts' | 'lots' | 'invoices';
  count: number;
  /** Worded for its count: "1 Document draft to check" reads "Document draft to check". */
  label: string;
  where: string;
  to: string;
}

export interface HomePrice {
  referenceId: string;
  name: string;
  /** In the reference's unit, as the price page shows it. */
  value: string;
  unitLabel: string;
  /** The change since the previous price; null when there is no previous price. */
  change: { direction: Trend; size: string } | null;
  /** ISO date the price is for. */
  date: string;
  /** KNOWN when the price is published for today, else LAST KNOWN. */
  status: 'known' | 'last_known';
  to: string;
}

export interface HomeHedge {
  metal: string;
  /** Quantities in metric tons (2 decimals). */
  pricedMt: string;
  unpricedMt: string;
  /** Share of the total that is priced, 0 to 100, whole number. */
  pricedPct: number;
}

export interface HomeDue {
  kind: 'call-off' | 'delivery';
  /** "Call-off PC000001/01" */
  what: string;
  /** ISO date. */
  date: string;
  to: string;
}

export interface HomeContracts {
  purchase: number;
  sales: number;
  next: HomeDue[];
}

export interface HomeCounts {
  companies: number;
  materials: number;
  customers: number;
  vendors: number;
}

export interface HomeSummary {
  setup: SetupStep[];
  waiting: WaitingItem[];
  prices: HomePrice[];
  hedging: HomeHedge[];
  contracts: HomeContracts;
  /** The last entries of Recent changes; null for a member, who is not allowed to read them. */
  activity: RecentChange[] | null;
  counts: HomeCounts;
}

export const HOME_PATHS = {
  companies: '/master-data/companies',
  materials: '/master-data/materials',
  customers: '/master-data/customers',
  vendors: '/master-data/vendors',
  newContract: '/process/purchasing/contracts/new',
  purchaseContracts: '/process/purchasing/contracts',
  salesContracts: '/process/sales/contracts',
  documents: '/laimon/documents/new',
  quality: '/process/quality/analysis',
  invoices: '/process/purchasing/invoices',
  hedging: '/process/hedging',
  recentChanges: '/settings/recent-changes',
} as const;

/** How many entries Recent activity shows. */
export const ACTIVITY_LIMIT = 5;

export function setupDone(steps: readonly SetupStep[]): number {
  return steps.filter((s) => s.done).length;
}

/** "2 of 6 done". */
export function setupProgressText(steps: readonly SetupStep[]): string {
  return `${setupDone(steps)} of ${steps.length} done`;
}

/** Share of the checklist that is done, whole percent. */
export function setupPercent(steps: readonly SetupStep[]): number {
  return steps.length === 0 ? 0 : Math.round((setupDone(steps) / steps.length) * 100);
}

export function totalWaiting(items: readonly WaitingItem[]): number {
  return items.reduce((sum, i) => sum + i.count, 0);
}

/** "4 items" / "1 item". */
export function waitingText(items: readonly WaitingItem[]): string {
  const n = totalWaiting(items);
  return n === 1 ? '1 item' : `${n} items`;
}

/** The arrow and size of a price change: "▲ 0.0500", "▼ 85.00". */
export function changeText(change: HomePrice['change']): string {
  if (!change) return 'First price';
  if (change.direction === 'same') return '= no change';
  return `${change.direction === 'up' ? '▲' : '▼'} ${change.size}`;
}

/** The bar width as a CSS percentage, kept within 0 to 100. */
export function barWidth(pct: number): string {
  return `${Math.min(100, Math.max(0, pct))}%`;
}

/** "09 Dec 17:19": the day as everywhere in the app and the time of day (UTC, as stored). */
export function whenText(iso: string): string {
  const day = formatDate(iso).slice(0, 6);
  const time = /[T ](\d{2}:\d{2})/.exec(iso)?.[1];
  return time ? `${day} ${time}` : day;
}

/** What an activity row says: the subject, and the value after when there is one ("Role of ann@x.test: admin"). */
export function activityText(change: Pick<RecentChange, 'subject' | 'after'>): string {
  return change.after ? `${change.subject}: ${change.after}` : change.subject;
}
