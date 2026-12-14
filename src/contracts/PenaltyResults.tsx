import { penaltyUnitLabels } from './penalties';
import {
  penaltyFigureText,
  penaltyStageLabels,
  type ContractPenalties,
  type PenaltyLineResult,
  type PenaltyStageResult,
  type SourcePenalty,
} from './penalty-engine';

/**
 * The impurity penalties of a contract on its Quality tab: per lot (or delivery without lots) the
 * provisional and final result side by side, per element and in total. A missing assay reads
 * "Not calculable", never 0; a stage without its analysis reads "No analysis yet".
 */
export function PenaltyResults({ penalties }: { penalties: ContractPenalties }) {
  const { currency } = penalties;
  if (penalties.sources.length === 0) {
    return <p className="muted rv-empty">No lots or declared deliveries to calculate yet.</p>;
  }
  return (
    <div className="penalty-results">
      {penalties.sources.map((s) => (
        <SourceTable key={s.id} source={s} currency={currency} />
      ))}
      <table className="rv-table" aria-label="Penalty totals of the contract">
        <tbody>
          <tr>
            <th scope="row">Contract total, provisional</th>
            <td data-testid="penalty-total-provisional">
              {penaltyFigureText(penalties.totals.provisional, currency)}
            </td>
          </tr>
          <tr>
            <th scope="row">Contract total, final</th>
            <td data-testid="penalty-total-final">
              {penaltyFigureText(penalties.totals.final, currency)}
            </td>
          </tr>
          <tr>
            <th scope="row">Deducted from the contract value</th>
            <td data-testid="penalty-total-applied">
              {penaltyFigureText(penalties.totals.applied, currency)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function stageNote(stage: PenaltyStageResult): string | null {
  if (stage.status === 'no_analysis') return 'No analysis yet';
  return stage.stageCode ? `${stage.stageCode} analysis` : 'declared assays';
}

function Cells({
  line,
  stage,
  currency,
}: {
  line: PenaltyLineResult | undefined;
  stage: PenaltyStageResult;
  currency: string;
}) {
  if (stage.status === 'no_analysis' || !line) {
    return (
      <>
        <td className="muted">—</td>
        <td className="muted">—</td>
        <td className="muted">—</td>
      </>
    );
  }
  const notCalculable =
    line.notCalculable === 'missing_assay'
      ? `Not calculable (no ${line.missing.join(', ')} assay)`
      : 'Not calculable';
  return (
    <>
      <td>
        {line.assay === null ? notCalculable : `${line.assay} ${penaltyUnitLabels[line.unit]}`}
      </td>
      <td>
        {line.perUnit === null ? 'Not calculable' : penaltyFigureText(line.perUnit, currency)}
        {line.capped ? ' (capped)' : ''}
      </td>
      <td>{line.amount === null ? notCalculable : penaltyFigureText(line.amount, currency)}</td>
    </>
  );
}

function SourceTable({ source, currency }: { source: SourcePenalty; currency: string }) {
  const { provisional, final } = source;
  const rows = provisional.lines.length > 0 ? provisional.lines : final.lines;
  const label = source.kind === 'lot' ? `Lot ${source.number}` : `Delivery ${source.number}`;
  const totalFor = (stage: PenaltyStageResult) =>
    stage.status === 'no_analysis' ? '—' : penaltyFigureText(stage.amount, currency);
  const perUnitTotal = (stage: PenaltyStageResult) =>
    stage.status === 'no_analysis'
      ? '—'
      : [
          rows.some((r) => r.rateBasis === 'dmt')
            ? `${penaltyFigureText(stage.perDmt, currency)} /dmt`
            : null,
          rows.some((r) => r.rateBasis === 'wmt')
            ? `${penaltyFigureText(stage.perWmt, currency)} /wmt`
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
  return (
    <section className="penalty-results__source" aria-label={`Penalties of ${label}`}>
      <h4>
        {label}
        {source.kind === 'delivery' ? ' (declared, no lots yet)' : ''}
        {' · '}
        {source.dmt === null ? 'DMT not known' : `${source.dmt} dmt`}
        {' · '}
        {source.applied
          ? `value uses ${penaltyStageLabels[source.applied].toLowerCase()}`
          : 'no analysis yet'}
      </h4>
      <table className="rv-table">
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              Element
            </th>
            <th scope="col" rowSpan={2}>
              Basis
            </th>
            <th scope="colgroup" colSpan={3}>
              Provisional · {stageNote(provisional)}
            </th>
            <th scope="colgroup" colSpan={3}>
              Final · {stageNote(final)}
            </th>
          </tr>
          <tr>
            <th scope="col">Assay</th>
            <th scope="col">Per unit</th>
            <th scope="col">Amount</th>
            <th scope="col">Assay</th>
            <th scope="col">Per unit</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={r.lineNo}>
              <th scope="row">{r.elements}</th>
              <td>per {r.rateBasis}</td>
              <Cells line={provisional.lines[n]} stage={provisional} currency={currency} />
              <Cells line={final.lines[n]} stage={final} currency={currency} />
            </tr>
          ))}
          <tr>
            <th scope="row" colSpan={2}>
              Total
            </th>
            <td />
            <td>{perUnitTotal(provisional)}</td>
            <td>{totalFor(provisional)}</td>
            <td />
            <td>{perUnitTotal(final)}</td>
            <td>{totalFor(final)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
