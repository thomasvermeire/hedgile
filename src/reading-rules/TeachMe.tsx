import { useState } from 'react';
import { api } from '../web/api';
import { ruleForField } from './rules';

interface Props {
  draftId: string;
  /** Field name -> label of the draft's kind. */
  fieldLabels: Record<string, string>;
  /** The vendor the draft is about, when it is one vendor of master data: a rule can be only for it. */
  vendor: { id: string; name: string } | null;
  /** Called after the rules were saved, so the page shows them. */
  onSaved: () => void;
}

/**
 * Teach me: the person writes feedback on how this document should have been read, for one field or in
 * general (one rule per line). Hedgile then shows the rule wording it would save, editable, and saves
 * nothing until the person confirms it with Save. No AI is involved: the proposed wording is the person's
 * own text, with the field's name in front for a rule about one field.
 */
export function TeachMe({ draftId, fieldLabels, vendor, onSaved }: Props) {
  const [field, setField] = useState('');
  const [feedback, setFeedback] = useState('');
  const [proposals, setProposals] = useState<string[] | null>(null);
  const [onlyVendor, setOnlyVendor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);

  function propose() {
    const label = field ? (fieldLabels[field] ?? field) : null;
    const lines = feedback
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (label ? ruleForField(label, line) : line));
    if (lines.length === 0) {
      setError('Write what Laimon or Claude should do differently');
      return;
    }
    setError(null);
    setSaved(0);
    setProposals(lines);
  }

  async function save() {
    const rules = (proposals ?? []).map((p) => p.trim()).filter(Boolean);
    if (rules.length === 0) {
      setError('There is no rule to save');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.post(`/laimon/drafts/${encodeURIComponent(draftId)}/rules`, {
        rules: rules.map((instruction) => ({
          instruction,
          partnerId: onlyVendor && vendor ? vendor.id : null,
        })),
      });
      if (!result.ok) {
        setError(Object.values(result.errors).join(' ') || 'The rule could not be saved');
        return;
      }
      setSaved(rules.length);
      setProposals(null);
      setFeedback('');
      onSaved();
    } catch {
      setError('The rule could not be saved right now');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-form teach-me" aria-label="Teach me">
      <h2>Teach me</h2>
      <p className="muted">
        Something read wrongly? Say how this kind of document should be read. You check the wording
        of each rule before it is saved, and it applies to the next readings.
      </p>
      {proposals === null ? (
        <>
          <label>
            About
            <select value={field} onChange={(e) => setField(e.target.value)}>
              <option value="">Anything on this document</option>
              {Object.entries(fieldLabels).map(([name, label]) => (
                <option key={name} value={name}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Your feedback
            <textarea
              rows={3}
              value={feedback}
              placeholder="e.g. Our contract number is the buyer's reference"
              onChange={(e) => setFeedback(e.target.value)}
            />
          </label>
          <button type="button" className="button" onClick={propose}>
            Review the rule
          </button>
        </>
      ) : (
        <>
          <p>
            <strong>
              {proposals.length === 1 ? 'This rule will be saved' : 'These rules will be saved'}
            </strong>
            , for this kind of document. Change the wording if you want.
          </p>
          {proposals.map((text, i) => (
            <label key={i}>
              Rule {proposals.length > 1 ? i + 1 : ''}
              <textarea
                rows={2}
                value={text}
                onChange={(e) =>
                  setProposals(proposals.map((p, j) => (j === i ? e.target.value : p)))
                }
              />
            </label>
          ))}
          {vendor && (
            <label className="teach-me__vendor">
              <input
                type="checkbox"
                checked={onlyVendor}
                onChange={(e) => setOnlyVendor(e.target.checked)}
              />{' '}
              Only for {vendor.name}
            </label>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={() => void save()}
            >
              Save {proposals.length === 1 ? 'rule' : 'rules'}
            </button>
            <button type="button" className="button" onClick={() => setProposals(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
      {saved > 0 && <p role="status">{saved === 1 ? 'Rule saved.' : `${saved} rules saved.`}</p>}
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </section>
  );
}
