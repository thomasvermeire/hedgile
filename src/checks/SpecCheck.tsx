import { isProblem, specStatusLabels, type ContractSpecCheck } from './spec';

/** Every lot's analysis against the contract limits; a value outside them is highlighted. */
export function SpecCheck({ check }: { check: ContractSpecCheck }) {
  if (check.lots.length === 0) return <p className="muted">No lots yet.</p>;
  return (
    <>
      <p>
        {check.outOfSpecLots === 0
          ? 'All lots are within the contract specification.'
          : `${check.outOfSpecLots} lot${check.outOfSpecLots === 1 ? ' is' : 's are'} outside the contract specification.`}
      </p>
      <p className="muted">Limits are the contract’s Contractual analysis.</p>
      {check.lots.map((lot) => (
        <section key={lot.lotId} aria-label={`Spec check of lot ${lot.lotNumber}`}>
          <h4>
            {lot.lotNumber} · {lot.stageCode ? `${lot.stageCode} quality` : 'no quality yet'}
            {lot.source === 'typical' ? ' (typical analysis)' : ''}
            {lot.source === 'contractual' ? ' (contractual analysis)' : ''} ·{' '}
            <span className={lot.withinSpec ? 'check-badge' : 'check-badge check-badge--flagged'}>
              {lot.withinSpec ? 'Within spec' : 'Out of spec'}
            </span>
          </h4>
          <table className="process-table">
            <thead>
              <tr>
                <th>Element</th>
                <th>Basis</th>
                <th>Min %</th>
                <th>Max %</th>
                <th>Analysed %</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {lot.lines.map((line) => (
                <tr key={line.element} className={isProblem(line.status) ? 'check-flagged' : ''}>
                  <td>{line.element}</td>
                  <td>{line.basis}</td>
                  <td>{line.minPct ?? '–'}</td>
                  <td>{line.maxPct ?? '–'}</td>
                  <td>{line.actualPct ?? '–'}</td>
                  <td>{specStatusLabels[line.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
