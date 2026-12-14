import { useState } from 'react';
import { Form } from 'react-router';
import { formatDate } from '../ui/format';
import { DateField } from '../ui/FormTemplate';
import { today } from '../posting/dates';
import { penaltyFigureText, type SourcePenalty } from './penalty-engine';
import {
  decisionTitle,
  rejectionDecisionLabels,
  rejectionDecisions,
  rejectionWarningText,
  type RejectionDecision,
  type RejectionWarning,
} from './rejection';

/** The rejection-limit warning (story 6b1e8e1a): which rows are above their limit, by which analysis. */
export function RejectionWarningNote({
  warning,
  subject,
}: {
  warning: RejectionWarning;
  /** "This lot" / "Lot PC000001/01/1/01" / "Delivery ..." */
  subject: string;
}) {
  return (
    <p className="rejection-warning" role="alert" data-testid="rejection-warning">
      <strong>Above the rejection limit.</strong> {subject}: {rejectionWarningText(warning)}
    </p>
  );
}

/** "Rejected by Ann Smith on 14 Dec 2026 · Note: ..." */
export function DecisionSummary({ decision }: { decision: RejectionDecision }) {
  return (
    <p className="rejection-decision" data-testid="rejection-decision">
      <strong>{decisionTitle(decision)}</strong> by {decision.decidedByName ?? 'unknown user'} on{' '}
      {formatDate(decision.postingDate)}
      {decision.decision === 'accept'
        ? ` · extra costs ${decision.extraCosts ? penaltyFigureText(decision.extraCosts, decision.currency) : 'none'}`
        : ' · left out of the penalty and valuation totals'}
      {decision.note ? ` · Note: ${decision.note}` : ''}
    </p>
  );
}

/**
 * The lot page's card: the warning, the decision so far and the form to record (or change) it. Shown only
 * when the lot's applied assay is above a rejection limit or a decision exists. The form posts
 * `intent=rejection-decision` to the lot route's action, outside the lot form.
 */
export function LotRejectionCard({
  source,
  currency,
  errors = {},
}: {
  source: SourcePenalty;
  currency: string;
  errors?: Record<string, string>;
}) {
  const [choice, setChoice] = useState<string>(source.decision?.decision ?? '');
  const [editing, setEditing] = useState(source.decision === null);
  if (!source.rejectionWarning && !source.decision) return null;
  return (
    <section className="rejection-card" aria-label="Rejection limit">
      <h2 className="rejection-card__title">Impurity rejection limit</h2>
      {source.rejectionWarning ? (
        <RejectionWarningNote warning={source.rejectionWarning} subject="This lot" />
      ) : null}
      {source.decision ? <DecisionSummary decision={source.decision} /> : null}
      {!editing ? (
        <button type="button" className="button" onClick={() => setEditing(true)}>
          Change the decision
        </button>
      ) : (
        <Form method="post" className="rejection-card__form" aria-label="Rejection decision">
          <input type="hidden" name="intent" value="rejection-decision" />
          <fieldset className="rejection-card__choices">
            <legend>Decision</legend>
            {rejectionDecisions.map((d) => (
              <label key={d}>
                <input
                  type="radio"
                  name="decision"
                  value={d}
                  checked={choice === d}
                  onChange={() => setChoice(d)}
                />{' '}
                {rejectionDecisionLabels[d]}
              </label>
            ))}
            {errors.decision ? <p className="field__error">{errors.decision}</p> : null}
          </fieldset>
          <p className="muted">
            {choice === 'reject'
              ? 'The lot is marked rejected: it carries no penalty and leaves the penalty totals, the contract value and valuation runs from the decision date.'
              : choice === 'accept'
                ? 'The penalty continues at the same rate above the rejection limit; documented extra costs are added to it.'
                : 'Choose what the buyer decided.'}
          </p>
          {choice === 'accept' ? (
            <label className="form-field">
              <span>Extra costs ({currency})</span>
              <input
                name="extraCosts"
                inputMode="decimal"
                placeholder="Optional"
                defaultValue={source.decision?.extraCosts ?? ''}
              />
              {errors.extraCosts ? <span className="field__error">{errors.extraCosts}</span> : null}
            </label>
          ) : null}
          <label className="form-field">
            <span>Note</span>
            <textarea
              name="note"
              rows={2}
              placeholder="Optional"
              defaultValue={source.decision?.note ?? ''}
            />
            {errors.note ? <span className="field__error">{errors.note}</span> : null}
          </label>
          <DateField
            label="Decision date"
            name="postingDate"
            defaultValue={today()}
            error={errors.postingDate}
            hint="The decision counts from this date (valuation runs on or after it)."
          />
          <button type="submit" className="button button--primary" disabled={choice === ''}>
            Record decision
          </button>
        </Form>
      )}
    </section>
  );
}

/** The contract's line per source: warning and decision (the decision is recorded on the lot). */
export function SourceRejection({ source, lotUrl }: { source: SourcePenalty; lotUrl?: string }) {
  if (!source.rejectionWarning && !source.decision) return null;
  const subject =
    source.kind === 'lot' ? `Lot ${source.number}` : `Delivery ${source.number} (declared)`;
  return (
    <div className="rejection-source">
      {source.rejectionWarning ? (
        <RejectionWarningNote warning={source.rejectionWarning} subject={subject} />
      ) : null}
      {source.decision ? (
        <DecisionSummary decision={source.decision} />
      ) : source.kind === 'lot' ? (
        <p className="muted">
          No decision yet. {lotUrl ? <a href={lotUrl}>Record reject or accept on the lot</a> : null}
        </p>
      ) : (
        <p className="muted">
          A delivery without lots only shows the warning: record the decision on its lots once they
          are received.
        </p>
      )}
    </div>
  );
}
