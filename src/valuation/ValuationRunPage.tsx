import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, type FieldErrors } from '../web/api';
import { DateInput } from '../ui/DateInput';
import {
  describeScope,
  progressPercent,
  RUN_STATUS_LABELS,
  type StartRunInput,
  type ValuationRun,
} from './runs';

const POLL_MS = 1000;
/** A run still queued after this many polls is poked: the background task may have been cut off. */
const POKE_AFTER_POLLS = 2;

interface Props {
  runs: ValuationRun[];
  /** Today (UTC, YYYY-MM-DD): the run date offered first. */
  today: string;
  /** Companies to choose from when the organisation has several (each with its valuation method). */
  companies?: Array<{ id: string; name: string; stockValuationMethod: string | null }>;
  /** Poll interval, for tests. */
  pollMs?: number;
}

const isActive = (run: ValuationRun) => run.status === 'queued' || run.status === 'running';

/** Hedging > Valuation Run: start a run on any date and follow it; every run is kept as a simulation. */
export function ValuationRunPage({
  runs: initial,
  today,
  companies = [],
  pollMs = POLL_MS,
}: Props) {
  const [runs, setRuns] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [starting, setStarting] = useState(false);
  const queuedPolls = useRef(new Map<string, number>());

  const activeIds = runs
    .filter(isActive)
    .map((r) => r.id)
    .join(',');
  useEffect(() => {
    if (!activeIds) return undefined;
    const replace = (run: ValuationRun) =>
      setRuns((all) => all.map((r) => (r.id === run.id ? run : r)));
    const timer = setInterval(() => {
      for (const id of activeIds.split(',')) {
        void (async () => {
          let { run } = await api.get<{ run: ValuationRun }>(
            `/valuation-runs/${encodeURIComponent(id)}`
          );
          const polls = run.status === 'queued' ? (queuedPolls.current.get(id) ?? 0) + 1 : 0;
          queuedPolls.current.set(id, polls);
          if (polls >= POKE_AFTER_POLLS) {
            queuedPolls.current.set(id, 0);
            const poked = await api.post<{ run: ValuationRun }>(
              `/valuation-runs/${encodeURIComponent(id)}/process`
            );
            if (poked.ok) run = poked.data.run;
          }
          replace(run);
        })();
      }
    }, pollMs);
    return () => clearInterval(timer);
  }, [activeIds, pollMs]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = form.get(name);
      return typeof value === 'string' ? value.trim() : '';
    };
    const metals = text('metals')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    const body: StartRunInput = {
      runDate: text('runDate'),
      scope: {
        ...(text('companyId') ? { companyId: text('companyId') } : {}),
        ...(metals.length ? { metals } : {}),
        ...(text('periodFrom') ? { periodFrom: text('periodFrom') } : {}),
        ...(text('periodTo') ? { periodTo: text('periodTo') } : {}),
        ...(form.get('includeKnown') ? { includeKnown: true } : {}),
      },
    };
    setStarting(true);
    setErrors({});
    const result = await api.post<{ run: ValuationRun }>('/valuation-runs', body);
    setStarting(false);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const started = result.data.run;
    setRuns((all) => [started, ...all.filter((r) => r.id !== started.id)]);
  }

  const error = (name: string) =>
    errors[name] ? (
      <p className="field__error" role="alert">
        {errors[name]}
      </p>
    ) : null;

  return (
    <>
      <title>Valuation Run · Hedgile</title>
      <p className="breadcrumb">Process / Hedging</p>
      <h1>Valuation Run</h1>
      <p className="muted">
        Revalue the hedging lines on any date: only what is posted on or before the run date counts.
        Every run is saved as a simulation and feeds the Metal Report.
      </p>

      <form className="valuation-form" onSubmit={submit} aria-label="Start a valuation run">
        <div className="field">
          <label htmlFor="runDate">Run date</label>
          <DateInput id="runDate" name="runDate" defaultValue={today} required />
          {error('runDate')}
        </div>
        <div className="field">
          <label htmlFor="metals">Metals</label>
          <input id="metals" name="metals" placeholder="All, or e.g. Nickel, Cobalt" />
        </div>
        <div className="field">
          <label htmlFor="periodFrom">Quote days from</label>
          <DateInput id="periodFrom" name="periodFrom" />
        </div>
        <div className="field">
          <label htmlFor="periodTo">Quote days to</label>
          <DateInput id="periodTo" name="periodTo" />
          {error('scope.periodTo')}
        </div>
        {companies.length > 1 && (
          <div className="field">
            <label htmlFor="companyId">Company (valuation method)</label>
            <select id="companyId" name="companyId" defaultValue="">
              <option value="">Choose…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.stockValuationMethod ?? 'WAVG'})
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field field--check">
          <label>
            <input type="checkbox" name="includeKnown" /> Re-price KNOWN lines from the price table
          </label>
          <p className="muted">KNOWN hedging lines keep their frozen price by default.</p>
        </div>
        {error('scope.companyId')}
        {error('scope.contractId')}
        {error('form')}
        <button type="submit" className="button button--primary" disabled={starting}>
          {starting ? 'Starting…' : 'Start valuation run'}
        </button>
      </form>

      <h2>Simulations</h2>
      {runs.filter((r) => r.status === 'done').length >= 2 && (
        <p>
          <Link to="/process/hedging/valuation-run/compare">Compare two runs</Link>
        </p>
      )}
      {runs.length === 0 ? (
        <div className="empty-state">
          <p>No valuation run yet. Start one above.</p>
        </div>
      ) : (
        <div className="price-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Run date</th>
                <th scope="col">Scope</th>
                <th scope="col">Status</th>
                <th scope="col">Started by</th>
                <th scope="col">Started</th>
                <th scope="col">
                  <span className="visually-hidden">Report</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <td>{run.number}</td>
                  <td>{run.runDate}</td>
                  <td>{describeScope(run.scope)}</td>
                  <td>
                    <span className={`run-status run-status--${run.status}`}>
                      {RUN_STATUS_LABELS[run.status]}
                    </span>
                    {isActive(run) && (
                      <>
                        {' '}
                        <progress
                          value={progressPercent(run)}
                          max={100}
                          aria-label={`${run.number} progress`}
                        />{' '}
                        <span className="muted">
                          {run.progressDone} of {run.progressTotal} lines
                        </span>
                      </>
                    )}
                    {run.status === 'failed' && run.error && (
                      <p className="field__error">{run.error}</p>
                    )}
                  </td>
                  <td>{run.startedByName ?? '—'}</td>
                  <td>{run.systemDate.slice(0, 10)}</td>
                  <td>
                    {run.status === 'done' && (
                      <Link to={`/process/hedging/reporting?run=${encodeURIComponent(run.id)}`}>
                        Metal Report
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
