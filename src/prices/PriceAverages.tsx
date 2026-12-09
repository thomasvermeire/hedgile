import { formatDecimal } from '../units/format';
import { monthLabel, type MonthlyAverage } from './averages';

/** The average price of each month, in the unit of the reference (newest month first). */
export function PriceAverages({
  averages,
  unitLabel,
}: {
  averages: MonthlyAverage[];
  unitLabel: string;
}) {
  return (
    <section className="card mp-card" aria-label="Monthly averages">
      <h2 className="mp-card__title">Monthly average</h2>
      <p className="mp-hint">Used for month-average quotational periods (M+n).</p>
      {averages.length === 0 ? (
        <p className="muted">No prices yet.</p>
      ) : (
        <table className="mp-table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="mp-num">
                Average ({unitLabel})
              </th>
              <th scope="col" className="mp-num">
                Prices
              </th>
            </tr>
          </thead>
          <tbody>
            {averages.map((a) => (
              <tr key={a.month}>
                <th scope="row">{monthLabel(a.month)}</th>
                <td
                  className="mp-num mp-strong"
                  title={`Average of the ${a.count} prices published in ${monthLabel(a.month)}`}
                >
                  {formatDecimal(a.average)}
                </td>
                <td className="mp-num">{a.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
