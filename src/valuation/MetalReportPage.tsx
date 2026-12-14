import { MetalReportTable } from './MetalReportTable';
import type { ContractValue } from './penalties';
import type { MetalReport } from './report';
import type { ValuationRun } from './runs';

interface Props {
  /** The runs that are done, newest first. */
  runs: ValuationRun[];
  /** The selected run and its report; null when there is no run to show. */
  selected: {
    run: ValuationRun;
    reports: MetalReport[];
    /** Contracts with a penalty schedule, net of the penalties the run applied. */
    contractValues?: ContractValue[];
  } | null;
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
          {selected?.contractValues?.length ? (
            <ContractValuesNetOfPenalties values={selected.contractValues} />
          ) : null}
        </>
      )}
    </>
  );
}

const stageText = (stage: ContractValue['sources'][number]['stage']) =>
  stage === 'final' ? 'final' : stage === 'provisional' ? 'provisional' : 'no analysis';

/** Contract and lot values of the run less the impurity penalties it applied (final, else provisional). */
function ContractValuesNetOfPenalties({ values }: { values: ContractValue[] }) {
  return (
    <section aria-label="Contract values net of penalties">
      <h2>Contract values net of impurity penalties</h2>
      <p className="muted">
        Value of the run&apos;s lines (USD) less the penalty of each lot: the final amount once a
        final analysis was posted by the run date, else the provisional one. A row that could not be
        calculated is left out of the deduction.
      </p>
      <table className="rv-table">
        <thead>
          <tr>
            <th scope="col">Contract / lot</th>
            <th scope="col">Penalty used</th>
            <th scope="col">Value (USD)</th>
            <th scope="col">Penalty (USD)</th>
            <th scope="col">Net value (USD)</th>
          </tr>
        </thead>
        <tbody>
          {values.flatMap((c) => [
            <tr key={c.contractId}>
              <th scope="row">{c.contractNumber}</th>
              <td />
              <td>{c.grossUsd}</td>
              <td>{c.penaltyUsd}</td>
              <td>{c.netUsd}</td>
            </tr>,
            ...c.sources.map((s) => (
              <tr key={`${c.contractId}:${s.id}`}>
                <td>
                  {s.kind === 'lot' ? 'Lot' : 'Delivery'} {s.number}
                </td>
                <td>
                  {stageText(s.stage)}
                  {s.complete ? '' : ' (part not calculable)'}
                </td>
                <td>{s.grossUsd ?? '—'}</td>
                <td>{s.penaltyUsd}</td>
                <td>{s.netUsd ?? '—'}</td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
    </section>
  );
}
