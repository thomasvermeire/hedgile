import { formatDecimal } from '../units/format';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { MetalReportGraph } from './MetalReportGraph';
import type { MetalReport } from './report';

interface Props {
  runId: string;
  report: MetalReport;
}

const kgText = (value: string | null) => (value === null ? '' : formatDecimal(value));

/** The Metal Report of one metal: volume (kg metal), total value (USD) and unit price (USD/kg metal). */
export function MetalReportTable({ runId, report }: Props) {
  const figure = (text: string | null, field: string) =>
    text === null ? null : (
      <ProvenanceValue objectType="valuation_run" objectId={runId} field={field}>
        {formatDecimal(text)}
      </ProvenanceValue>
    );
  return (
    <section className="metal-report" aria-label={`${report.metal} Metal Report`}>
      <h2>{report.metal}</h2>
      <p className="muted">
        Closing rate {formatDecimal(report.closingRate)} USD/kg on {report.closingDate}. Valuation
        method {report.method}.
      </p>
      <MetalReportGraph report={report} />
      <div className="price-table">
        <table>
          <caption className="visually-hidden">{report.metal} Metal Report</caption>
          <thead>
            <tr>
              <th scope="col">{report.metal}</th>
              <th scope="col" className="num">
                Volume (kg metal)
              </th>
              <th scope="col" className="num">
                Total value (USD)
              </th>
              <th scope="col" className="num">
                Unit price (USD/kg metal)
              </th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => {
              const field = `${report.metal}.${row.key}`;
              return (
                <tr key={row.key} className={row.total ? 'metal-report__total' : undefined}>
                  <th scope="row">{row.label}</th>
                  <td className="num">{figure(row.kg, field) ?? kgText(row.kg)}</td>
                  <td className="num">{figure(row.valueUsd, field)}</td>
                  <td className="num">{figure(row.unitPrice, field)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
