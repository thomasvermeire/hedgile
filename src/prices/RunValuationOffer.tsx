import { useState } from 'react';
import { Link } from 'react-router';
import type { ValuationRun } from '../valuation/runs';
import { api } from '../web/api';

interface Props {
  /** The date of the price that was just saved: it becomes the run date. */
  date: string;
  /** The posting date of that price; a run only counts what is posted on or before its run date. */
  postingDate?: string;
}

/** The Valuation Run page with the run date filled in, for what a one-click run cannot decide (e.g. the company). */
export const valuationRunUrl = (date: string) =>
  `/process/hedging/valuation-run?runDate=${encodeURIComponent(date)}`;

/**
 * Shown after a price is saved: values the hedging lines on the date of that price in one click, so price
 * entry and valuation are one gesture. The run is the normal valuation run, started with the price's date as
 * its run date; it finishes in the background and is followed on the Valuation Run page.
 */
export function RunValuationOffer({ date, postingDate }: Props) {
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'starting' }
    | { kind: 'started'; run: ValuationRun }
    | { kind: 'failed'; message: string }
  >({ kind: 'idle' });

  async function start() {
    setState({ kind: 'starting' });
    const result = await api.post<{ run: ValuationRun }>('/valuation-runs', { runDate: date });
    setState(
      result.ok
        ? { kind: 'started', run: result.data.run }
        : { kind: 'failed', message: Object.values(result.errors).join(' ') }
    );
  }

  return (
    <div className="run-valuation-offer" role="status">
      <p>Price for {date} saved.</p>
      {postingDate && postingDate > date && (
        <p className="muted">
          Its posting date ({postingDate}) is after {date}, so a run on {date} does not count this
          price yet. Backdate the posting date to {date} or earlier to include it.
        </p>
      )}
      {state.kind === 'started' ? (
        <p>
          Valuation run {state.run.number} started with run date {state.run.runDate}.{' '}
          <Link to="/process/hedging/valuation-run">Follow it under Valuation Run</Link>
        </p>
      ) : (
        <>
          <button
            type="button"
            className="button"
            disabled={state.kind === 'starting'}
            onClick={() => void start()}
          >
            {state.kind === 'starting' ? 'Starting…' : `Run valuation on ${date}`}
          </button>{' '}
          <Link to={valuationRunUrl(date)}>Choose scope first</Link>
        </>
      )}
      {state.kind === 'failed' && (
        <p className="field__error" role="alert">
          {state.message || 'The valuation run could not be started.'}
        </p>
      )}
    </div>
  );
}
