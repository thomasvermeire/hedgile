import { formatDecimal } from '../units/format';
import type { MonthlyAverage } from './averages';

/** The average price of each month, in the unit of the reference (newest month first). */
export function PriceAverages({
  averages,
  unitLabel,
}: {
  averages: MonthlyAverage[];
  unitLabel: string;
}) {
  if (averages.length === 0) return null;
  return (
    <section className="price-averages" aria-label="Monthly averages">
      <h2>Monthly average</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col" className="num">
              Average ({unitLabel})
            </th>
            <th scope="col" className="num">
              Prices
            </th>
          </tr>
        </thead>
        <tbody>
          {averages.map((a) => (
            <tr key={a.month}>
              <th scope="row">{a.month}</th>
              <td
                className="num"
                title={`Average of the ${a.count} prices published in ${a.month}`}
              >
                {formatDecimal(a.average)}
              </td>
              <td className="num">{a.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
