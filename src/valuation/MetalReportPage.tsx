import { MetalReportTable } from './MetalReportTable';
import type { MetalReport } from './report';
import type { ValuationRun } from './runs';

interface Props {
  /** The runs that are done, newest first. */
  runs: ValuationRun[];
  /** The selected run and its report; null when there is no run to show. */
  selected: { run: ValuationRun; reports: MetalReport[] } | null;
}

/** Hedging > Reporting: the Metal Report of a valuation run, one table per metal. */
export function MetalReportPage({ runs, selected }: Props) {
  return (
    <>
      <title>Metal Report · Hedgile</title>
      <p className="breadcrumb">Process / Hedging</p>
      <h1>Metal Report</h1>
      <p className="muted">
        The exposure per metal as it was on the run date of a valuation run. Select a figure to see
        why it is what it is.
      </p>

      {runs.length === 0 ? (
        <div className="empty-state">
          <p>No finished valuation run yet. Start one under Valuation Run.</p>
        </div>
      ) : (
        <>
          <form method="get" className="valuation-form" aria-label="Choose a valuation run">
            <div className="field">
              <label htmlFor="run">Valuation run</label>
              <select id="run" name="run" defaultValue={selected?.run.id ?? ''}>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.number} · run date {r.runDate}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="button">
              Show
            </button>
          </form>
          {selected && selected.reports.length === 0 ? (
            <div className="empty-state">
              <p>This run has no lines to report.</p>
            </div>
          ) : null}
          {selected?.reports.map((report) => (
            <MetalReportTable key={report.metal} runId={selected.run.id} report={report} />
          ))}
        </>
      )}
    </>
  );
}
