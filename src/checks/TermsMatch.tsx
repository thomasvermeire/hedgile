import { StatusChip, type ChipTone } from '../ui/DataTable';
import { formatDate, formatNumber } from '../ui/format';
import { formatDeviation } from './deviation';
import {
  termsGroups,
  termsStatusLabels,
  type TermsMatch,
  type TermsRow,
  type TermsStatus,
} from './terms-match';

const TONES: Record<TermsStatus, ChipTone> = {
  match: 'success',
  deviation: 'danger',
  one_side: 'danger',
  not_stated: 'neutral',
  not_comparable: 'neutral',
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER = /^[-+]?\d+(\.\d+)?$/;

/** A value as read: dates as 25 Dec 2018, plain numbers grouped, texts as they are; nothing is "–". */
function value(v: string | null): string {
  if (v === null) return '–';
  if (DATE.test(v)) return formatDate(v);
  if (NUMBER.test(v)) return formatNumber(v);
  return v;
}

function deviation(r: TermsRow): string {
  if (r.rule === 'tolerance') return r.deviation === null ? '–' : formatDeviation(r.deviation);
  if (r.status === 'deviation') return r.deviation ?? 'differs';
  return r.status === 'match' ? 'none' : '–';
}

/**
 * The terms and prices the invoice prints against the contract and its pricing lines (story 6b1d7e86): contract
 * value, invoice value and deviation per check; beyond the Settings tolerance, any difference in an exact-match
 * field, and a charge or penalty on one side only are highlighted.
 */
export function TermsMatchSection({ terms }: { terms: TermsMatch }) {
  const title = 'Terms and prices against the contract';
  if (!terms.applies) {
    return (
      <section aria-label={title}>
        <h2>{title}</h2>
        <p className="muted">{terms.reason}</p>
      </section>
    );
  }
  return (
    <section aria-label={title}>
      <h2>
        {title}{' '}
        {terms.highlighted === 0 ? (
          <StatusChip tone="success">Terms match</StatusChip>
        ) : (
          <StatusChip tone="danger">
            {terms.highlighted} {terms.highlighted === 1 ? 'deviation' : 'deviations'}
          </StatusChip>
        )}
      </h2>
      <p className="muted">
        Unit prices, charge rates, the provisional % and the impurity penalty are highlighted beyond
        the three-way match tolerance (±{terms.tolerancePct}%, Settings &gt; Parameters); payable %,
        currency, incoterm, origin, charge basis, due date and pricing month on any difference. Unit
        prices are Hedgile&apos;s average of the {terms.kind} QP, converted to the printed price
        unit.
      </p>
      <table className="process-table" aria-label="Contract and invoice terms">
        <thead>
          <tr>
            <th>Check</th>
            <th>Contract / Hedgile</th>
            <th>Invoice</th>
            <th>Deviation</th>
            <th>Status</th>
          </tr>
        </thead>
        {termsGroups.map(({ group, title: groupTitle }) => {
          const rows = terms.rows.filter((r) => r.group === group);
          if (rows.length === 0) return null;
          return (
            <tbody key={group}>
              <tr>
                <th colSpan={5} scope="colgroup">
                  {groupTitle}
                </th>
              </tr>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  data-key={r.key}
                  className={r.highlighted ? 'check-flagged' : ''}
                  aria-label={r.label}
                >
                  <td>
                    {r.label}
                    {r.unit ? <span className="muted"> ({r.unit})</span> : null}
                    <div className="muted">{r.source}</div>
                    {r.note ? <div className="muted">{r.note}</div> : null}
                  </td>
                  <td>{value(r.contract)}</td>
                  <td>{value(r.invoice)}</td>
                  <td>{deviation(r)}</td>
                  <td>
                    <StatusChip tone={TONES[r.status]}>{termsStatusLabels[r.status]}</StatusChip>
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </section>
  );
}
