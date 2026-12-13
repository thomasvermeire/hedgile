import type { DraftFields } from './kinds';
import { parseChargeMoneyLines, parseMetalLines } from './invoice-draft-money';

const KINDS = new Set(['provisional_invoice', 'final_invoice']);

/** The money blocks Laimon read from an invoice, read-only (corrections go through "Correct a value"). */
export function InvoiceMoneyCard({ kind, fields }: { kind: string; fields: DraftFields }) {
  if (!KINDS.has(kind)) return null;
  const value = (name: string) => fields[name]?.value ?? null;
  const metals = parseMetalLines(value('metalLines'));
  const charges = parseChargeMoneyLines(value('chargeLines'));
  const problems = [...metals.unreadable, ...charges.unreadable];
  const totals: [string, string | null, string][] = [
    ['Total value', value('totalValue'), ''],
    ['Provisional', value('provisionalPct'), '%'],
    ['Provisional amount due', value('provisionalAmountDue'), ''],
  ];
  if (
    problems.length === 0 &&
    metals.lines.length + charges.lines.length === 0 &&
    totals.every(([, v]) => v === null)
  ) {
    return null;
  }
  return (
    <section className="panel-form invoice-money" aria-label="Invoice money">
      <h2>Prices, charges and totals</h2>
      {problems.length > 0 && (
        <p className="notice" role="alert">
          Some lines could not be read: {problems.join('; ')}
        </p>
      )}
      {metals.lines.length > 0 && (
        <table aria-label="Metal price lines">
          <thead>
            <tr>
              <th>Metal</th>
              <th>Price unit</th>
              <th>Unit price</th>
              <th>Payable %</th>
              <th>Payable amount</th>
            </tr>
          </thead>
          <tbody>
            {metals.lines.map((l) => (
              <tr key={l.metal}>
                <td>{l.metal}</td>
                <td>{l.priceUnit}</td>
                <td>{l.unitPrice}</td>
                <td>{l.payablePct}%</td>
                <td>{l.payableAmount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {charges.lines.length > 0 && (
        <table aria-label="Charge lines">
          <thead>
            <tr>
              <th>Charge</th>
              <th>Unit basis</th>
              <th>Rate</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {charges.lines.map((l, i) => (
              <tr key={`${l.name}-${i}`}>
                <td>{l.name}</td>
                <td>{l.unitBasis || '-'}</td>
                <td>{l.rate || '-'}</td>
                <td>{l.onFinal ? 'On final invoice' : l.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl>
        {totals.map(([label, v, suffix]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{v === null ? <span className="muted">not found</span> : `${v}${suffix}`}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
