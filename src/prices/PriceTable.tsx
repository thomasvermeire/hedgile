import { Fragment, type ReactNode } from 'react';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { formatDecimal } from '../units/format';
import { trend, type Trend } from './price-units';
import { PriceReviewRow, type ReviewActions } from './PriceReviewRow';
import type { PriceRow } from './types';

const TREND_CLASS: Record<Trend, string> = {
  up: 'price--up',
  down: 'price--down',
  same: 'price--same',
};
const TREND_TEXT: Record<Trend, string> = {
  up: 'higher than the previous price',
  down: 'lower than the previous price',
  same: 'same as the previous price (or no previous price)',
};

interface Props {
  /** Every price; sorted newest first here whatever the order given. */
  prices: PriceRow[];
  unitLabel: string;
  /** A first row above the newest price, e.g. the entry row for the next date. */
  entryRow?: ReactNode;
  /** What accepting, correcting and asking Laimon do for a flagged price; without it flags are only shown. */
  review?: ReviewActions;
}

/**
 * One row per price date, newest first. A price lower than the one before it (the next row down)
 * is red, higher is green, equal (or the first ever) is black.
 */
export function PriceTable({ prices, unitLabel, entryRow, review }: Props) {
  const rows = [...prices].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="price-table">
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col" className="num">
              Price ({unitLabel})
            </th>
            <th scope="col">Posting date</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {entryRow}
          {rows.map((row, i) => {
            const t = trend(row.valueKg, rows[i + 1]?.valueKg ?? null);
            const flagged = row.review?.status === 'flagged';
            return (
              <Fragment key={row.id}>
                <tr
                  className={flagged ? 'price-row--flagged' : undefined}
                  data-review={row.review?.status}
                >
                  <td>{row.date}</td>
                  <td className={`num ${TREND_CLASS[t]}`} data-trend={t}>
                    <ProvenanceValue objectType="price" objectId={row.id} field="value">
                      {formatDecimal(row.value)}
                    </ProvenanceValue>
                    <span className="visually-hidden"> {TREND_TEXT[t]}</span>
                  </td>
                  <td>{row.postingDate}</td>
                  <td className="capitalize">
                    {row.sourceType}
                    {row.review ? (
                      <span className={`price-badge price-badge--${row.review.status}`}>
                        {row.review.status === 'flagged'
                          ? 'flagged'
                          : row.review.status === 'accepted'
                            ? 'accepted'
                            : 'corrected'}
                      </span>
                    ) : null}
                  </td>
                </tr>
                {review && flagged ? (
                  <PriceReviewRow row={row} unitLabel={unitLabel} colSpan={4} {...review} />
                ) : null}
              </Fragment>
            );
          })}
          {rows.length === 0 && !entryRow ? (
            <tr>
              <td colSpan={4} className="muted">
                No prices yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
