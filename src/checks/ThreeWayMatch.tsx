import { Fragment } from 'react';
import { formatDeviation } from './deviation';
import { matchGroups, type MatchRow, type ThreeWayMatch as Match } from './three-way';

const cell = (value: string | null) => value ?? '–';

function Row({ row }: { row: MatchRow }) {
  return (
    <tr className={row.status === 'flagged' ? 'check-flagged' : ''}>
      <td>
        {row.label}
        {row.unit ? <span className="muted"> ({row.unit})</span> : null}
      </td>
      <td>{cell(row.contract)}</td>
      <td>{cell(row.delivery)}</td>
      <td>{cell(row.analysis)}</td>
      <td>{cell(row.invoice)}</td>
      <td title={row.expectedSource}>{cell(row.expected)}</td>
      <td>{row.status === 'not_comparable' ? 'n/a' : formatDeviation(row.deviationPct)}</td>
    </tr>
  );
}

/**
 * One invoice side by side with the contract, the delivery and the quality, each figure compared
 * with the system's own and its deviation shown; rows beyond the tolerance are highlighted.
 */
export function ThreeWayMatch({ match }: { match: Match }) {
  return (
    <section aria-label={`Three-way match of ${match.invoiceNumber}`}>
      <h4>
        {match.invoiceNumber} ·{' '}
        {match.flagged === 0 ? (
          <span className="check-badge">Within ±{match.tolerancePct}%</span>
        ) : (
          <span className="check-badge check-badge--flagged">
            {match.flagged} above ±{match.tolerancePct}%
          </span>
        )}
      </h4>
      <p className="muted">
        Compared with the{' '}
        {match.qualityStage === 'lots' ? 'lots' : `${match.qualityStage} analysis`} of{' '}
        {match.deliveryNumber ?? 'the contract'}; tolerance {match.tolerancePct}% (Settings).
        {match.notComparable > 0
          ? ` ${match.notComparable} figure${match.notComparable === 1 ? ' has' : 's have'} nothing to be compared with yet.`
          : ''}
      </p>
      <table className="process-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Contract</th>
            <th>Delivery</th>
            <th>Analysis</th>
            <th>Invoice</th>
            <th>Hedgile</th>
            <th>Deviation</th>
          </tr>
        </thead>
        <tbody>
          {matchGroups.map((group) => {
            const rows = match.rows.filter((r) => r.group === group.id);
            if (rows.length === 0) return null;
            return (
              <Fragment key={group.id}>
                <tr>
                  <th colSpan={7}>{group.label}</th>
                </tr>
                {rows.map((row) => (
                  <Row key={row.key} row={row} />
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
