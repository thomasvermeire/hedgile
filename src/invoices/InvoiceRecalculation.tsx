import { StatusChip, type ChipTone } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import {
  recalcStatusLabels,
  type InvoiceRecalculation,
  type RecalcGroup,
  type RecalcRow,
  type RecalcStatus,
} from './recalculate';

const TONES: Record<RecalcStatus, ChipTone> = {
  match: 'success',
  difference: 'danger',
  affected: 'warning',
  not_calculable: 'neutral',
  not_printed: 'neutral',
  later: 'info',
};

const GROUPS: { group: RecalcGroup; title: string }[] = [
  { group: 'weights', title: 'Weights and contained metal' },
  { group: 'metals', title: 'Payable metal' },
  { group: 'charges', title: 'Charges and deductions' },
  { group: 'totals', title: 'Totals' },
];

/** A signed amount in brackets when negative, as invoices print deductions: (146,149.76). */
function figure(value: string | null, row: RecalcRow): string {
  if (value === null) return '–';
  if (row.measure === 'amount' && value.startsWith('-')) return `(${formatNumber(value.slice(1))})`;
  return formatNumber(value);
}

/**
 * The invoice recalculated from its own printed inputs (story 6b1d7e73): printed and recalculated side by
 * side with the difference, per line; a difference beyond the tolerance and every figure that follows from
 * it are highlighted. An internal check of the vendor's arithmetic, not the comparison with the contract.
 */
export function InvoiceRecalculationSection({ recalc }: { recalc: InvoiceRecalculation }) {
  const title = 'Recalculated from the invoice’s own inputs';
  if (!recalc.applies) {
    return (
      <section aria-label={title}>
        <h2>{title}</h2>
        <p className="muted">{recalc.reason}</p>
      </section>
    );
  }
  return (
    <section aria-label={title}>
      <h2>
        {title}{' '}
        {recalc.highlighted === 0 ? (
          <StatusChip tone="success">Arithmetic matches</StatusChip>
        ) : (
          <StatusChip tone="danger">
            {recalc.differences} {recalc.differences === 1 ? 'difference' : 'differences'},{' '}
            {recalc.highlighted} highlighted
          </StatusChip>
        )}
      </h2>
      <p className="muted">
        Every derived figure is worked out again from the figures the invoice prints, each from the
        printed figures it depends on; a line that follows a difference is highlighted too.
        Tolerance (Settings &gt; Parameters): {recalc.tolerance.amount} {recalc.currency} for
        amounts, {recalc.tolerance.quantityPct}% for quantities.
      </p>
      <table className="process-table" aria-label="Printed and recalculated figures">
        <thead>
          <tr>
            <th>Figure</th>
            <th>Calculation</th>
            <th>Printed</th>
            <th>Recalculated</th>
            <th>Difference</th>
            <th>Status</th>
          </tr>
        </thead>
        {GROUPS.map(({ group, title: groupTitle }) => {
          const rows = recalc.rows.filter((r) => r.group === group);
          if (rows.length === 0) return null;
          return (
            <tbody key={group}>
              <tr>
                <th colSpan={6} scope="colgroup">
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
                    {r.label} <span className="muted">({r.unit})</span>
                  </td>
                  <td>
                    {r.formula}
                    {r.note ? <div className="muted">{r.note}</div> : null}
                  </td>
                  <td>{figure(r.printed, r)}</td>
                  <td>{figure(r.recalculated, r)}</td>
                  <td>{r.difference === null ? '–' : formatNumber(r.difference)}</td>
                  <td>
                    <StatusChip tone={TONES[r.status]}>{recalcStatusLabels[r.status]}</StatusChip>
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
