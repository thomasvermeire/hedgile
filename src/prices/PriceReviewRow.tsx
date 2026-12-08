import { useState } from 'react';
import { formatDeviation } from '../checks/deviation';
import type { PriceRow } from './types';

export interface ReviewActions {
  onAccept: (priceId: string) => void;
  onCorrect: (priceId: string, value: string) => void;
  onExplain: (priceId: string) => void;
  /** False when Laimon is off: the "Ask Laimon again" button is hidden (the rule-based text stays). Default true. */
  laimonEnabled?: boolean;
  /** An error from the last action, by price id (shown under that price). */
  errors?: Record<string, string>;
  /** The price an action is running for. */
  busyId?: string | null;
}

interface Props extends ReviewActions {
  row: PriceRow;
  unitLabel: string;
  colSpan: number;
}

/**
 * The line under a flagged price: why it is flagged (the rule's figures), Laimon's explanation (or
 * Hedgile's own when Laimon is off) and the two ways out: accept the price or correct it.
 */
export function PriceReviewRow({
  row,
  unitLabel,
  colSpan,
  onAccept,
  onCorrect,
  onExplain,
  laimonEnabled = true,
  errors = {},
  busyId = null,
}: Props) {
  const review = row.review;
  const [value, setValue] = useState('');
  if (!review || review.status !== 'flagged') return null;
  const busy = busyId === row.id;
  const error = errors[row.id];
  return (
    <tr className="price-review" data-testid={`review-${row.id}`}>
      <td colSpan={colSpan}>
        <div
          className="price-review__body"
          role="group"
          aria-label={`Review of the price of ${row.date}`}
        >
          <p className="price-review__flag">
            <strong>Flagged:</strong> {formatDeviation(review.deviationPct)} against the previous
            price ({review.previousValue} {unitLabel} on {review.previousDate}); the threshold is{' '}
            {review.thresholdPct}%. It is left out of valuation until you accept or correct it.
          </p>
          {review.explanation ? (
            <p className="price-review__explanation">
              <span className="price-review__source">
                {review.explanationSource === 'laimon' ? 'Laimon' : 'Hedgile'}:
              </span>{' '}
              {review.explanation}
            </p>
          ) : null}
          <div className="price-review__actions">
            <button type="button" disabled={busy} onClick={() => onAccept(row.id)}>
              Accept {row.value} {unitLabel}
            </button>
            <label>
              <span className="visually-hidden">Corrected price ({unitLabel})</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder={`Corrected price (${unitLabel})`}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={busy || value.trim() === ''}
              onClick={() => onCorrect(row.id, value.trim())}
            >
              Correct
            </button>
            {laimonEnabled && (
              <button
                type="button"
                className="button--small"
                disabled={busy}
                onClick={() => onExplain(row.id)}
              >
                Ask Laimon again
              </button>
            )}
          </div>
          {error ? (
            <p role="alert" className="field__error">
              {error}
            </p>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
