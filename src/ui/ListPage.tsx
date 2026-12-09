import { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigation } from 'react-router';
import { DataTable, type Column } from './DataTable';
import { FilterBar } from './FilterBar';
import { DateField } from './FormTemplate';
import {
  emptyFilters,
  type FilterOption,
  filterListRows,
  listFiltersActive,
  newestFirst,
  optionsFrom,
  PAGE_SIZES,
  readPageSize,
  showingText,
  sliceRows,
  visibleCount,
  writePageSize,
  type ListFilterValues,
  type ListRules,
  type Noun,
  type PageSize,
} from './list-view';
import { PageHeader, type BreadcrumbItem } from './PageHeader';

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The primary button at the top right of a list: "+ New delivery", a link to the form's own page. */
export function NewButton({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="button button--primary">
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M8 3v10M3 8h10" />
      </svg>
      {children}
    </Link>
  );
}

/** "Show [10][25][50][All]": how many rows the list starts with (remembered by the page). */
export function PageSizeControl({
  value,
  onChange,
}: {
  value: PageSize;
  onChange: (size: PageSize) => void;
}) {
  return (
    <div className="page-size" role="group" aria-label="Rows to show">
      <span className="muted">Show</span>
      <div className="segmented">
        {PAGE_SIZES.map((size) => (
          <button
            key={size}
            type="button"
            className="segmented__option"
            aria-pressed={value === size}
            onClick={() => onChange(size)}
          >
            {size === 'all' ? 'All' : size}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Show 10 more", centred under the table while rows are left. */
export function ShowMore({ step, onClick }: { step: number; onClick: () => void }) {
  return (
    <div className="show-more">
      <button type="button" className="button" onClick={onClick}>
        Show {step} more
      </button>
    </div>
  );
}

/** A list with nothing in it yet: invites to create the first record. */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state empty-state--centered">
      <p>
        <strong>{title}</strong>
      </p>
      {children && <p className="muted">{children}</p>}
      {action && <p>{action}</p>}
    </div>
  );
}

export interface ListSelect<Row> {
  /** Key of the filter, and its accessible name ("Contract"). */
  key: string;
  label: string;
  /** The empty choice ("All contracts"). */
  allLabel: string;
  /** The value and label a row contributes; the options are the distinct ones of the rows. */
  pick: (row: Row) => FilterOption | readonly FilterOption[] | null;
}

/**
 * State of a list page: the search, the key filters and the date range, the rows narrowed by them and
 * sorted newest first, and the page size (remembered per browser under one key per list).
 */
export function useListPage<Row>(args: {
  /** The list's name, the localStorage key is derived from it ("call-offs-purchase"). */
  list: string;
  rows: Row[];
  rules: ListRules<Row>;
  selects: ListSelect<Row>[];
}) {
  const { list, rows, rules, selects } = args;
  const keys = selects.map((s) => s.key);
  const [filters, setFilters] = useState<ListFilterValues>(() => emptyFilters(keys));
  const [size, setSizeState] = useState<PageSize>(() => readPageSize(browserStorage(), list));
  const [clicks, setClicks] = useState(0);
  // Bumped when the filters are cleared, so the date fields start empty again.
  const [cleared, setCleared] = useState(0);

  const matching = useMemo(
    () =>
      newestFirst(
        filterListRows(rows, filters, rules),
        (r) => rules.dateOf(r),
        (r) => rules.stampOf(r)
      ),
    [rows, filters, rules]
  );
  const count = visibleCount(size, clicks);
  const visible = sliceRows(matching, count);

  return {
    filters,
    matching,
    visible,
    size,
    step: size === 'all' ? 0 : size,
    hasMore: visible.length < matching.length,
    active: listFiltersActive(filters),
    cleared,
    selectOptions: selects.map((s) => ({ ...s, options: optionsFrom(rows, s.pick) })),
    setSearch: (search: string) => {
      setFilters((f) => ({ ...f, search }));
      setClicks(0);
    },
    setSelect: (key: string, value: string) => {
      setFilters((f) => ({ ...f, select: { ...f.select, [key]: value } }));
      setClicks(0);
    },
    setRange: (patch: { from?: string; to?: string }) => {
      setFilters((f) => ({ ...f, ...patch }));
      setClicks(0);
    },
    setSize: (next: PageSize) => {
      setSizeState(next);
      setClicks(0);
      writePageSize(browserStorage(), list, next);
    },
    showMore: () => setClicks((n) => n + 1),
    clear: () => {
      setFilters(emptyFilters(keys));
      setClicks(0);
      setCleared((n) => n + 1);
    },
  };
}

/**
 * One list screen of the standard: header (breadcrumb, title, summary, New button at the right), a
 * filter card (search, key filters, date range, Clear filters), the "Showing ..." line with the page
 * size, the table (newest first) and "Show N more". Filtering is done in the browser over `rows`.
 */
export function ListPage<Row>({
  list,
  breadcrumb,
  title,
  noun,
  summary,
  newTo,
  newLabel,
  rows,
  rules,
  selects,
  search,
  dateLabel,
  caption,
  columns,
  rowKey,
  rowHref,
  rowClassName,
  emptyHint,
}: {
  list: string;
  breadcrumb: BreadcrumbItem[];
  title: string;
  noun: Noun;
  /** The line under the title, from the rows that match (count and totals). */
  summary: (matching: Row[]) => ReactNode;
  newTo: string;
  /** "New delivery". */
  newLabel: string;
  rows: Row[];
  rules: ListRules<Row>;
  selects: ListSelect<Row>[];
  search: { label: string; placeholder: string };
  /** "Delivered": the date filters read "Delivered from" and "Delivered to"; without it there are none. */
  dateLabel?: string;
  caption: string;
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  rowHref?: (row: Row) => string;
  rowClassName?: (row: Row) => string;
  /** The sentence of the empty state ("Deliveries are booked against a call-off."). */
  emptyHint?: string;
}) {
  const page = useListPage({ list, rows, rules, selects });
  const navigation = useNavigation();
  const location = useLocation();
  // The same page is reloading (a changed address, a saved record): say so instead of showing stale rows.
  const loading =
    navigation.state === 'loading' && navigation.location?.pathname === location.pathname;
  const header = (
    <PageHeader
      breadcrumb={breadcrumb}
      title={title}
      action={<NewButton to={newTo}>{newLabel}</NewButton>}
    >
      {summary(page.matching)}
    </PageHeader>
  );

  if (loading) {
    return (
      <div className="list-page">
        {header}
        <p className="muted" role="status">
          Loading {noun.plural}…
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="list-page">
        {header}
        <EmptyState
          title={`No ${noun.plural} yet`}
          action={
            <Link to={newTo} className="button button--primary">
              Create the first {noun.singular}
            </Link>
          }
        >
          {emptyHint}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="list-page">
      {header}
      <FilterBar
        search={{
          label: search.label,
          placeholder: search.placeholder,
          value: page.filters.search,
          onChange: page.setSearch,
        }}
        filters={page.selectOptions.map((s) => ({
          label: s.label,
          allLabel: s.allLabel,
          value: page.filters.select[s.key] ?? '',
          options: s.options,
          onChange: (value: string) => page.setSelect(s.key, value),
        }))}
        active={page.active}
        onClear={page.clear}
      >
        {dateLabel && (
          <>
            <DateField
              key={`from-${page.cleared}`}
              label={`${dateLabel} from`}
              name="from"
              defaultValue=""
              onValueChange={(from) => page.setRange({ from })}
            />
            <DateField
              key={`to-${page.cleared}`}
              label={`${dateLabel} to`}
              name="to"
              defaultValue=""
              onValueChange={(to) => page.setRange({ to })}
            />
          </>
        )}
      </FilterBar>

      <div className="list-toolbar">
        <p className="muted" role="status">
          {showingText({
            shown: page.visible.length,
            total: page.matching.length,
            filtered: page.active,
            noun,
          })}
        </p>
        <PageSizeControl value={page.size} onChange={page.setSize} />
      </div>

      <DataTable
        caption={caption}
        columns={columns}
        rows={page.visible}
        rowKey={rowKey}
        {...(rowHref ? { rowHref } : {})}
        {...(rowClassName ? { rowClassName } : {})}
        empty={
          <>
            No {noun.plural} match.{' '}
            <button type="button" className="link-button" onClick={page.clear}>
              Clear filters
            </button>
          </>
        }
      />
      {page.hasMore && <ShowMore step={page.step || 10} onClick={page.showMore} />}
    </div>
  );
}
