import { Fragment } from 'react';
import { StatusChip } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import { formatDeviation } from './deviation';
import type { TwoStepMatch, TwoStepStep } from './two-step';

const DERIVED_TITLE = "Worked out from the contract item's typical analysis";

function StepHeader({ step }: { step: TwoStepStep }) {
  return (
    <th scope="col" title={step.source}>
      {step.label}
      {step.reference ? <div className="muted">{step.reference}</div> : null}
      {step.stated ? <div className="muted">{step.stated}</div> : null}
    </th>
  );
}

/** One step's figure: the delivery of a provisional invoice shows what is left after the other invoices. */
function Value({ step, measure }: { step: TwoStepStep; measure: string }) {
  const value = (step.net ?? step.values)[measure] ?? null;
  if (value === null) return <>–</>;
  const derived = step.derived.includes(measure);
  return (
    <>
      <span title={derived ? DERIVED_TITLE : undefined} className={derived ? 'muted' : undefined}>
        {formatNumber(value)}
        {derived ? '*' : ''}
      </span>
      {step.net ? (
        <div className="muted">
          {formatNumber(step.values[measure] ?? null)} −{' '}
          {formatNumber(step.alreadyInvoiced?.[measure] ?? null)}
        </div>
      ) : null}
    </>
  );
}

/**
 * The two-step match of an invoice (improvement 6b1d7e9b): the chain contract -> call-off -> delivery ->
 * invoice on the contract's quantity basis, the deviation per step pair (beyond the three-way-match tolerance
 * highlighted), the contract tolerance band and double invoicing. A step without figures says why.
 */
export function TwoStepMatchSection({ match }: { match: TwoStepMatch }) {
  const title =
    match.kind === 'final'
      ? 'Two-step match: final invoice against the lots'
      : 'Two-step match: provisional invoice against the declared delivery';
  const { band, doubleInvoicing: dbl } = match;
  const rowCount = match.measures.length + 1;
  return (
    <section aria-label="Two-step match" data-testid="two-step-match">
      <h2>
        {title}{' '}
        {match.flagged === 0 ? (
          <StatusChip tone="success">Within ±{match.tolerancePct}%</StatusChip>
        ) : (
          <StatusChip tone="danger">
            {match.flagged} {match.flagged === 1 ? 'point' : 'points'} to check
          </StatusChip>
        )}
      </h2>
      <p className="muted" data-testid="two-step-source">
        Matched against: {match.sourceText} Every step on the contract basis ({match.basis.label},{' '}
        {match.basis.unit}); tolerance ±{match.tolerancePct}% (Settings). Figures marked * come from
        the contract item&apos;s typical analysis.
      </p>

      {band ? (
        <p data-testid="two-step-band">
          Contract tolerance band
          {band.optionHolder
            ? ` (±${band.tolerancePct}% at the ${band.optionHolder}'s option)`
            : ''}
          : <strong>{band.text}</strong>{' '}
          {band.within === null ? null : band.within ? (
            <StatusChip tone="success">Within the band</StatusChip>
          ) : (
            <StatusChip tone="danger">Outside the band</StatusChip>
          )}
        </p>
      ) : null}

      <table className="process-table" aria-label="Quantity chain">
        <thead>
          <tr>
            <th scope="col">Figure</th>
            {match.steps.map((s) => (
              <StepHeader key={s.key} step={s} />
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              On the contract basis{' '}
              <span className="muted">
                ({match.basis.unit} {match.basis.label})
              </span>
            </th>
            {match.steps.map((s) =>
              s.missing ? (
                <td
                  key={s.key}
                  rowSpan={rowCount}
                  className="muted"
                  data-testid={`missing-${s.key}`}
                >
                  {s.missing}
                </td>
              ) : (
                <td key={s.key}>
                  <strong>{formatNumber(s.basisQuantity)}</strong>
                </td>
              )
            )}
          </tr>
          {match.measures.map((m) => (
            <tr key={m.key}>
              <th scope="row">
                {m.label} <span className="muted">({m.unit})</span>
              </th>
              {match.steps.map((s) =>
                s.missing ? null : (
                  <td key={s.key}>
                    <Value step={s} measure={m.key} />
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {match.steps
        .filter((s) => s.note)
        .map((s) => (
          <p key={s.key} className="muted">
            {s.label}: {s.note}
          </p>
        ))}

      <table className="process-table" aria-label="Deviation per step">
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              Figure
            </th>
            {match.pairs.map((p) => (
              <th scope="colgroup" colSpan={2} key={p.from}>
                {p.label}
              </th>
            ))}
          </tr>
          <tr>
            {match.pairs.map((p) => (
              <Fragment key={p.from}>
                <th scope="col">Difference</th>
                <th scope="col">%</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {match.measures.map((m) => (
            <tr key={m.key}>
              <th scope="row">
                {m.label} <span className="muted">({m.unit})</span>
              </th>
              {match.pairs.map((p) => {
                const r = p.rows.find((x) => x.key === m.key);
                const flagged = r?.status === 'flagged';
                const cls = flagged ? 'check-flagged' : undefined;
                if (!r || r.status === 'not_comparable') {
                  return (
                    <td key={p.from} colSpan={2} className="muted" title={p.missing ?? undefined}>
                      n/a
                    </td>
                  );
                }
                return (
                  <Fragment key={p.from}>
                    <td className={cls}>{formatNumber(r.difference)}</td>
                    <td className={cls} data-flagged={flagged ? 'true' : undefined}>
                      {formatDeviation(r.deviationPct)}
                    </td>
                  </Fragment>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <section aria-label="Double invoicing" data-testid="double-invoicing">
        <h3>
          Other invoices on the delivery{' '}
          {dbl.flagged ? <StatusChip tone="danger">Double invoicing</StatusChip> : null}
        </h3>
        <p className={dbl.flagged ? undefined : 'muted'}>{dbl.text}</p>
        {dbl.others.length > 0 ? (
          <table className="process-table">
            <thead>
              <tr>
                <th scope="col">Invoice</th>
                <th scope="col">Date</th>
                <th scope="col">
                  Quantity ({match.basis.unit} {match.basis.label})
                </th>
                <th scope="col">Same invoice twice?</th>
              </tr>
            </thead>
            <tbody>
              {dbl.others.map((o) => (
                <tr key={o.id} className={o.duplicateOf ? 'check-flagged' : ''}>
                  <td>{o.externalNumber ?? o.number}</td>
                  <td>{o.invoiceDate}</td>
                  <td>{formatNumber(o.basisQuantity)}</td>
                  <td>{o.duplicateOf ? `Yes: ${o.duplicateOf}` : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {dbl.declared !== null && dbl.invoicedTotal !== null ? (
          <p className="muted">
            Provisional invoices of the delivery together: {formatNumber(dbl.invoicedTotal)}{' '}
            {match.basis.unit} against {formatNumber(dbl.declared)} declared (limit{' '}
            {formatNumber(dbl.limit)} with the tolerance).
          </p>
        ) : null}
      </section>
    </section>
  );
}
