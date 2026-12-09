/**
 * The list page standard, as pure functions (browser-safe): search + key filters + a date range,
 * newest first, and how many rows are shown (10 by default, Show 10 / 25 / 50 / All, "Show N more").
 * The rows are the ones the page loaded; nothing here talks to the server.
 */

export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZES = [10, 25, 50, 'all'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export function isPageSize(value: unknown): value is PageSize {
  return PAGE_SIZES.some((s) => s === value);
}

/** The localStorage key that remembers the page size of one list. */
export function pageSizeKey(list: string): string {
  return `hedgile.list.${list}.pageSize`;
}

/** The remembered choice, or 10 when there is none (or it is not one of the choices). */
export function readPageSize(storage: Pick<Storage, 'getItem'> | null, list: string): PageSize {
  try {
    const raw = storage?.getItem(pageSizeKey(list)) ?? null;
    if (raw === 'all') return 'all';
    const n = Number(raw);
    if (isPageSize(n)) return n;
  } catch {
    // storage blocked: fall through to the default
  }
  return DEFAULT_PAGE_SIZE;
}

export function writePageSize(
  storage: Pick<Storage, 'setItem'> | null,
  list: string,
  size: PageSize
): void {
  try {
    storage?.setItem(pageSizeKey(list), String(size));
  } catch {
    // a convenience only: losing the choice is fine
  }
}

export interface ListFilterValues {
  search: string;
  /** One value per key filter, "" for "All". */
  select: Record<string, string>;
  /** ISO dates, "" for no limit; inclusive. */
  from: string;
  to: string;
}

export function emptyFilters(keys: readonly string[]): ListFilterValues {
  return { search: '', select: Object.fromEntries(keys.map((k) => [k, ''])), from: '', to: '' };
}

export function listFiltersActive(f: ListFilterValues): boolean {
  return (
    f.search.trim() !== '' ||
    f.from !== '' ||
    f.to !== '' ||
    Object.values(f.select).some((v) => v !== '')
  );
}

/** What a list knows about its rows so the standard can search, filter and sort them. */
export interface ListRules<Row> {
  /** The words the search looks in (number, contract, partner ...). */
  searchText: (row: Row) => (string | null | undefined)[];
  /** One entry per key filter: the value a row has (null: none), or the values when it has several. */
  selects: Record<string, (row: Row) => string | readonly string[] | null>;
  /** The ISO date the range and the order use. */
  dateOf: (row: Row) => string;
  /** Tie-break for the order (newest written first), usually the system date. */
  stampOf: (row: Row) => string;
}

export function filterListRows<Row>(
  rows: Row[],
  f: ListFilterValues,
  rules: Pick<ListRules<Row>, 'searchText' | 'selects' | 'dateOf'>
): Row[] {
  const needle = f.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (needle) {
      const haystack = rules
        .searchText(row)
        .map((t) => t ?? '')
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    for (const [key, want] of Object.entries(f.select)) {
      if (!want) continue;
      const has = rules.selects[key]?.(row) ?? null;
      if (typeof has === 'string' ? has !== want : !has?.includes(want)) return false;
    }
    const date = rules.dateOf(row);
    if (f.from && date < f.from) return false;
    if (f.to && date > f.to) return false;
    return true;
  });
}

/** Newest first: by date, then by when the row was written. */
export function newestFirst<Row>(
  rows: Row[],
  dateOf: (row: Row) => string,
  stampOf: (row: Row) => string
): Row[] {
  return [...rows].sort((a, b) => {
    const byDate = dateOf(b).localeCompare(dateOf(a));
    return byDate !== 0 ? byDate : stampOf(b).localeCompare(stampOf(a));
  });
}

export function sliceRows<Row>(rows: Row[], count: number | 'all'): Row[] {
  return count === 'all' ? rows : rows.slice(0, count);
}

export interface FilterOption {
  value: string;
  label: string;
}

/** The distinct options of a filter taken from the rows (a row may offer several), sorted by label. */
export function optionsFrom<Row>(
  rows: Row[],
  pick: (row: Row) => FilterOption | readonly FilterOption[] | null
): FilterOption[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    const picked = pick(row);
    const list: readonly FilterOption[] =
      picked === null ? [] : 'value' in picked ? [picked] : picked;
    for (const o of list) if (!seen.has(o.value)) seen.set(o.value, o.label);
  }
  return [...seen.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** How many rows show: the chosen size plus what "Show N more" added (each click adds the size again). */
export function visibleCount(size: PageSize, clicks: number): number | 'all' {
  return size === 'all' ? 'all' : size * (1 + clicks);
}

export interface Noun {
  singular: string;
  plural: string;
}

/**
 * The line above the table: "Showing the 10 most recent of 46", "Showing all 46 deliveries" or,
 * while a filter is set, "Showing the 10 most recent of 12 matches" / "Showing all 3 matches".
 */
export function showingText(args: {
  shown: number;
  total: number;
  filtered: boolean;
  noun: Noun;
}): string {
  const { shown, total, filtered, noun } = args;
  if (shown < total) {
    return `Showing the ${shown} most recent of ${total}${filtered ? ' matches' : ''}`;
  }
  if (filtered) return `Showing all ${total} ${total === 1 ? 'match' : 'matches'}`;
  return `Showing all ${total} ${total === 1 ? noun.singular : noun.plural}`;
}
