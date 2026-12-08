import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface Column<Row> {
  key: string;
  /** The column's name ("NWW"). */
  header: string;
  /** The unit, shown in the header ("kg", "%"), never repeated in the cells. */
  unit?: string;
  /** Numbers: right-aligned with tabular figures. */
  numeric?: boolean;
  /** The cell that opens the record: its content becomes the link to `rowHref`. */
  primary?: boolean;
  render: (row: Row) => ReactNode;
}

/**
 * A list table: numbers right-aligned in tabular figures, units in the headers, and one cell per row
 * (the `primary` column) that is a real link to the record, so a row opens by keyboard and by
 * screen reader as well as by mouse.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  rowHref,
  rowClassName,
  empty,
  footer,
}: {
  /** What the table lists, for screen readers. */
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowHref?: (row: Row) => string;
  rowClassName?: (row: Row) => string;
  /** Shown instead of the rows when there are none. */
  empty?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="data-table">
      <div className="data-table__scroll">
        <table>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={c.numeric ? 'is-numeric' : undefined}>
                  {c.header}
                  {c.unit && (
                    <>
                      {' '}
                      <span className="data-table__unit">{c.unit}</span>
                    </>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className={rowClassName?.(row)}>
                {columns.map((c) => (
                  <td key={c.key} className={c.numeric ? 'is-numeric' : undefined}>
                    {c.primary && rowHref ? (
                      <Link to={rowHref(row)} className="data-table__open">
                        {c.render(row)}
                      </Link>
                    ) : (
                      c.render(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && empty && <div className="data-table__empty">{empty}</div>}
      </div>
      {footer && <div className="data-table__footer">{footer}</div>}
    </div>
  );
}

export type ChipTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/** A status as a chip: the word always shows, the colour only adds to it. */
export function StatusChip({
  tone = 'neutral',
  children,
}: {
  tone?: ChipTone;
  children: ReactNode;
}) {
  return <span className={`status-chip status-chip--${tone}`}>{children}</span>;
}
