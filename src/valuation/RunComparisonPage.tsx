import { Link } from 'react-router';
import { hedgingUrl } from '../hedging/views';
import { formatDecimal } from '../units/format';
import type { RunComparison } from './compare';
import type { ValuationRun } from './runs';

interface Props {
  /** The runs that are done, newest first. */
  runs: ValuationRun[];
  /** The comparison of the two selected runs; null until two runs are chosen. */
  comparison: RunComparison | null;
  fromId: string | null;
  toId: string | null;
}

/** A signed figure: differences show their sign so an increase and a decrease read at a glance. */
const signed = (value: string) => {
  const text = formatDecimal(value);
  return Number(value) > 0 ? `+${text}` : text;
};

/** Hedging > Valuation Run > Compare: what changed between two simulations. */
export function RunComparisonPage({ runs, comparison, fromId, toId }: Props) {
  return (
    <>
      <title>Compare runs · Hedgile</title>
      <p className="breadcrumb">Process / Hedging</p>
      <h1>Compare valuation runs</h1>
      <p className="muted">
        Which hedging lines went from LAST KNOWN to KNOWN between two runs, and how the exposure of
        each metal moved (second run minus first).
      </p>
      <form method="get" className="valuation-form" aria-label="Choose two valuation runs">
        {(['from', 'to'] as const).map((name) => (
          <div className="field" key={name}>
            <label htmlFor={name}>{name === 'from' ? 'First run' : 'Second run'}</label>
            <select id={name} name={name} defaultValue={(name === 'from' ? fromId : toId) ?? ''}>
              <option value="">Choose…</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.number} · run date {r.runDate}
                </option>
              ))}
            </select>
          </div>
        ))}
        <button type="submit" className="button">
          Compare
        </button>
      </form>

      {comparison === null ? (
        <div className="empty-state">
          <p>Choose two finished runs to compare.</p>
        </div>
      ) : (
        <>
          <h2>
            {comparison.from.number} ({comparison.from.runDate}) to {comparison.to.number} (
            {comparison.to.runDate})
          </h2>
          <h3>Lines that became KNOWN</h3>
          {comparison.becameKnown.length === 0 ? (
            <p className="muted">
              No hedging line went from LAST KNOWN to KNOWN between these runs.
            </p>
          ) : (
            <div className="price-table">
              <table>
                <caption className="visually-hidden">Lines that became KNOWN</caption>
                <thead>
                  <tr>
                    <th scope="col">Metal</th>
                    <th scope="col">Contract</th>
                    <th scope="col">Lot</th>
                    <th scope="col">Quote day</th>
                    <th scope="col" className="num">
                      Quantity (kg)
                    </th>
                    <th scope="col" className="num">
                      Old price (USD/kg)
                    </th>
                    <th scope="col" className="num">
                      New price (USD/kg)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.becameKnown.map((l) => (
                    <tr key={l.hedgingLineId}>
                      <td>{l.metal}</td>
                      <td>
                        <Link to={hedgingUrl({ pricingLineId: l.pricingLineId })}>
                          {l.contractNumber}
                        </Link>
                      </td>
                      <td>{l.lotNumber ?? '—'}</td>
                      <td>{l.quoteDay}</td>
                      <td className="num">{formatDecimal(l.quantityKg)}</td>
                      <td className="num">{formatDecimal(l.oldPrice)}</td>
                      <td className="num">{formatDecimal(l.newPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {comparison.linesAdded + comparison.linesRemoved > 0 && (
            <p className="muted">
              {comparison.linesAdded} hedging line(s) only in the second run,{' '}
              {comparison.linesRemoved} only in the first.
            </p>
          )}

          <h3>Exposure difference per metal</h3>
          {comparison.exposure.map((metal) => (
            <section key={metal.metal} aria-label={`${metal.metal} exposure difference`}>
              <h4>{metal.metal}</h4>
              <div className="price-table">
                <table>
                  <caption className="visually-hidden">{metal.metal} exposure difference</caption>
                  <thead>
                    <tr>
                      <th scope="col">Exposure</th>
                      <th scope="col" className="num">
                        First run (kg)
                      </th>
                      <th scope="col" className="num">
                        Second run (kg)
                      </th>
                      <th scope="col" className="num">
                        Difference (kg)
                      </th>
                      <th scope="col" className="num">
                        Difference (USD)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metal.rows.map((r) => (
                      <tr key={r.key}>
                        <th scope="row">{r.label}</th>
                        <td className="num">{formatDecimal(r.fromKg)}</td>
                        <td className="num">{formatDecimal(r.toKg)}</td>
                        <td className="num">{signed(r.differenceKg)}</td>
                        <td className="num">{signed(r.differenceValueUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
    </>
  );
}
