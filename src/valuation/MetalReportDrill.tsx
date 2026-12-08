import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatDecimal } from '../units/format';
import { api } from '../web/api';
import { rowName, type DrillDown } from './drill';

interface Props {
  runId: string;
  metal: string;
  rowKey: string;
  onClose: () => void;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; drill: DrillDown };

const SIDE = { buy: 'Purchase', sell: 'Sales' } as const;

/** The contracts, lots and hedging lines behind one figure of the Metal Report, and the proof that they add up. */
export function MetalReportDrill({ runId, metal, rowKey, onClose }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({ metal, row: rowKey });
    api
      .get<DrillDown>(`/valuation-runs/${encodeURIComponent(runId)}/drill?${query.toString()}`)
      .then((drill) => {
        if (current) setState({ status: 'ready', drill });
      })
      .catch(() => {
        if (current) setState({ status: 'error' });
      });
    return () => {
      current = false;
    };
  }, [runId, metal, rowKey]);

  if (state.status === 'loading') return <p role="status">Loading the lines…</p>;
  if (state.status === 'error')
    return <p role="alert">Could not load the lines behind this figure.</p>;
  const { drill } = state;
  const usd = drill.row.valueUsd !== null;

  return (
    <section
      className="metal-drill"
      aria-label={`Lines behind ${drill.metal} ${rowName(drill.row)}`}
    >
      <h3>
        {drill.metal}: {rowName(drill.row)}
      </h3>
      <p className="muted">
        {drill.run.number}, run date {drill.run.runDate}. {drill.row.formula}
      </p>
      {drill.basis === 'derived' ? (
        <>
          <p>
            This figure is worked out from other figures of the report
            {drill.derivedFrom.length > 0 ? ': ' : '.'}
            {drill.derivedFrom
              .map((r) => `${r.label} (${formatDecimal(r.kg ?? '0')} kg)`)
              .join(', ')}
          </p>
          {drill.groups.length > 0 ? <p>The lines behind those figures:</p> : null}
        </>
      ) : null}
      {drill.groups.length === 0 ? (
        <p>No lines.</p>
      ) : (
        drill.groups.map((group) => (
          <div key={group.contractId} className="metal-drill__group">
            <h4>
              <Link to={group.contractUrl}>{group.contractNumber}</Link>{' '}
              <span className="muted">{SIDE[group.side]} contract</span>{' '}
              <Link to={group.hedgingUrl}>Hedging lines</Link>
            </h4>
            <div className="price-table">
              <table>
                <caption className="visually-hidden">Lines of {group.contractNumber}</caption>
                <thead>
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Lot</th>
                    <th scope="col">Quote day</th>
                    <th scope="col" className="num">
                      Volume (kg metal)
                    </th>
                    {usd ? (
                      <th scope="col" className="num">
                        Value (USD)
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {group.entries.map((entry) => (
                    <tr key={entry.line.id}>
                      <td>
                        <Link to={entry.pricingLineUrl}>
                          {entry.line.lineKind === 'paper' ? 'Paper' : 'Physical'} line
                        </Link>
                      </td>
                      <td>
                        {entry.lotUrl ? (
                          <Link to={entry.lotUrl}>{entry.line.lotNumber ?? 'Lot'}</Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{entry.line.quoteDay}</td>
                      <td className="num">{formatDecimal(entry.kg)}</td>
                      {usd ? <td className="num">{formatDecimal(entry.valueUsd)}</td> : null}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={3}>
                      {group.contractNumber} total
                    </th>
                    <td className="num">{formatDecimal(group.kg)}</td>
                    {usd ? <td className="num">{formatDecimal(group.valueUsd)}</td> : null}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ))
      )}
      {drill.basis === 'derived' ? null : (
        <p className={drill.addsUp ? 'metal-drill__sum' : 'metal-drill__sum field__error'}>
          {drill.addsUp ? 'The lines add up to the figure: ' : 'The lines add up to '}
          {formatDecimal(drill.sum.kg)} kg
          {usd ? ` and ${formatDecimal(drill.sum.valueUsd)} USD` : ''}
          {drill.addsUp ? '.' : `, the report shows ${formatDecimal(drill.row.kg ?? '0')} kg.`}
        </p>
      )}
      <button type="button" className="button" onClick={onClose}>
        Close
      </button>
    </section>
  );
}
