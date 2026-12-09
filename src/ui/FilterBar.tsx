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
 * "Clear filters" shows only while something is set. Every control (search, selects, and the date
 * fields a screen adds) has its label on top and one shared style: 44 px high, 1px #d1d5db border,
 * 10 px radius, 12 px padding, 14 px text, so they all line up (design: List page standard).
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
      <div className="filter-bar__field filter-bar__search">
        <label htmlFor={searchId} className="filter-bar__label">
          Search
        </label>
        <input
          id={searchId}
          type="search"
          aria-label={search.label}
          className="filter-bar__control"
          value={search.value}
          placeholder={search.placeholder ?? search.label}
          onChange={(e) => search.onChange(e.target.value)}
        />
      </div>
      {filters.map((f) => (
        <label key={f.label} className="filter-bar__field">
          <span className="filter-bar__label">{f.label}</span>
          <select
            className="filter-bar__control filter-bar__select"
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
        </label>
      ))}
      {children}
      {onClear && active && (
        <button type="button" className="link-button filter-bar__clear" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
