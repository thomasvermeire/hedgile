import { useId, type ReactNode } from 'react';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterSpec {
  /** Names the filter ("Delivery"); the empty choice reads "Delivery: All". */
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  /** The empty choice's text ("All contracts"); default "<label>: All". */
  allLabel?: string;
}

/**
 * The bar above a table: a search box and three or four key filters (selects), plus anything else a
 * screen needs (a date range) as children. Controlled: the screen owns the values and narrows its rows.
 * "Clear filters" shows only while something is set.
 */
export function FilterBar({
  search,
  filters = [],
  children,
  onClear,
  active = false,
}: {
  search: { label: string; placeholder?: string; value: string; onChange: (value: string) => void };
  filters?: FilterSpec[];
  children?: ReactNode;
  onClear?: () => void;
  /** Whether any filter or the search is set. */
  active?: boolean;
}) {
  const searchId = useId();
  return (
    <div className="filter-bar" role="search" aria-label="Filter the list">
      <div className="filter-bar__search">
        <label htmlFor={searchId} className="visually-hidden">
          {search.label}
        </label>
        <input
          id={searchId}
          type="search"
          value={search.value}
          placeholder={search.placeholder ?? search.label}
          onChange={(e) => search.onChange(e.target.value)}
        />
      </div>
      {filters.map((f) => (
        <select
          key={f.label}
          aria-label={f.label}
          className="filter-bar__select"
          value={f.value}
          onChange={(e) => f.onChange(e.target.value)}
        >
          <option value="">{f.allLabel ?? `${f.label}: All`}</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ))}
      {children}
      {onClear && active && (
        <button type="button" className="link-button" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
