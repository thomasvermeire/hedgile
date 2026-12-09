import { Fragment, type ReactNode } from 'react';
import { sourceTypeLabels } from '../markets/markets';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { formatDate } from '../ui/format';
import { formatDecimal } from '../units/format';
import { priceDifference, trend, type Trend } from './price-units';
import { PriceReviewRow, type ReviewActions } from './PriceReviewRow';
import type { PriceRow } from './types';

const TREND_TEXT: Record<Trend, string> = {
  up: 'higher than the previous price',
  down: 'lower than the previous price',
  same: 'same as the previous price (or no previous price)',
};
const ARROW: Record<Trend, string> = { up: '▲', down: '▼', same: '–' };
const COLUMNS = 5;

interface Props {
  /** Every price; sorted newest first here whatever the order given. */
  prices: PriceRow[];
  unitLabel: string;
  /** A first row above the newest price, e.g. the entry row for the next date. */
  entryRow?: ReactNode;
  /** What accepting, correcting and asking Laimon do for a flagged price; without it flags are only shown. */
  review?: ReviewActions;
}

function Pencil() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  );
}

/** The Source cell: the chip (Upload, or amber Adjusted / Manual for a hand-changed price) and who and when. */
function SourceCell({ row }: { row: PriceRow }) {
  const badge = row.review ? (
    <span className={`price-badge price-badge--${row.review.status}`}>{row.review.status}</span>
  ) : null;
  if (row.adjustment) {
    return (
      <>
        <span className="mp-chip mp-chip--hand">
          <Pencil />
          Adjusted
        </span>{' '}
        <span className="mp-who">
          was {formatDecimal(row.adjustment.originalValue)} · {row.adjustment.by},{' '}
          {formatDate(row.adjustment.at)}
        </span>
        {badge}
      </>
    );
  }
  if (row.sourceType === 'manual') {
    return (
      <>
        <span className="mp-chip mp-chip--hand">
          <Pencil />
          Manual
        </span>{' '}
        <span className="mp-who">
          {row.enteredBy ? `${row.enteredBy}, ` : ''}
          {formatDate(row.systemDate)}
        </span>
        {badge}
      </>
    );
  }
  return (
    <>
      <span className="mp-chip">{sourceTypeLabels[row.sourceType]}</span>
      {badge}
    </>
  );
}

/**
 * One row per price date, newest first, in a card that scrolls under a sticky header. Change shows an
 * arrow and the difference to the price before (the next row down), so it does not depend on colour;
 * prices changed by hand (adjusted after an upload, or typed in) are highlighted.
 */
export function PriceTable({ prices, unitLabel, entryRow, review }: Props) {
  const rows = [...prices].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="card mp-prices" aria-label="Prices">
      <div className="mp-prices__head">
        <h2 className="mp-card__title">Prices</h2>
        <p className="mp-hint mp-hint--flush">
          Newest first. Add a price in the first row, or upload a file below. Prices changed by hand
          are highlighted.
        </p>
      </div>
      <div className="mp-prices__scroll">
        <table className="mp-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col" className="mp-num">
                Price ({unitLabel})
              </th>
              <th scope="col" className="mp-num">
                Change
              </th>
              <th scope="col">Posting date</th>
              <th scope="col">Source</th>
            </tr>
            {entryRow}
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const previous = rows[i + 1];
              const t = trend(row.valueKg, previous?.valueKg ?? null);
              const flagged = row.review?.status === 'flagged';
              const hand = row.adjustment !== null || row.sourceType === 'manual';
              const className = [flagged ? 'price-row--flagged' : '', hand ? 'mp-row--hand' : '']
                .filter(Boolean)
                .join(' ');
              return (
                <Fragment key={row.id}>
                  <tr
                    className={className || undefined}
                    data-review={row.review?.status}
                    data-hand={hand ? (row.adjustment ? 'adjusted' : 'manual') : undefined}
                  >
                    <td>{formatDate(row.date)}</td>
                    <td className="mp-num mp-price">
                      <ProvenanceValue objectType="price" objectId={row.id} field="value">
                        {formatDecimal(row.value)}
                      </ProvenanceValue>
                    </td>
                    <td className={`mp-num mp-change mp-change--${t}`} data-trend={t}>
                      {t === 'same' || !previous
                        ? ARROW.same
                        : `${ARROW[t]} ${priceDifference(row.value, previous.value)}`}
                      <span className="visually-hidden"> {TREND_TEXT[t]}</span>
                    </td>
                    <td>{formatDate(row.postingDate)}</td>
                    <td>
                      <SourceCell row={row} />
                    </td>
                  </tr>
                  {review && flagged ? (
                    <PriceReviewRow row={row} unitLabel={unitLabel} colSpan={COLUMNS} {...review} />
                  ) : null}
                </Fragment>
              );
            })}
            {rows.length === 0 && !entryRow ? (
              <tr>
                <td colSpan={COLUMNS} className="muted">
                  No prices yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
