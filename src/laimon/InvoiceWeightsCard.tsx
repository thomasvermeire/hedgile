import { useState } from 'react';
import {
  formatContainedMetals,
  formatWeightLines,
  invoiceWeightProblems,
  parseContainedMetals,
  parseWeightLines,
  plainFigure,
  type ContainedMetalLine,
  type WeightLine,
} from './invoice-draft-weights';
import type { DraftFields } from './kinds';

interface Props {
  draftId: string;
  fields: DraftFields;
  disabled?: boolean;
  onSaved: () => void;
}

/** Thousands separators out of the figures of a readable text; an unreadable one is left for the checks to name. */
function normalised<T>(
  text: string,
  parse: (t: string) => { lines: T[]; unreadable: string[] },
  format: (lines: T[]) => string
): string {
  const parsed = parse(text);
  return parsed.unreadable.length === 0 ? format(parsed.lines) : text;
}

const value = (fields: DraftFields, name: string) => fields[name]?.value ?? '';

/**
 * The weights and contained metals of an invoice draft: one row per container type and per element,
 * with the figures and units as printed. Saving sends the changed fields through the same hand-edit route
 * as every other correction (`POST /api/laimon/drafts/:id/fields`), so a later reading keeps them.
 */
export function InvoiceWeightsCard({ draftId, fields, disabled, onSaved }: Props) {
  const [weights, setWeights] = useState<WeightLine[]>(
    () => parseWeightLines(value(fields, 'weightLines')).lines
  );
  const [metals, setMetals] = useState<ContainedMetalLine[]>(
    () => parseContainedMetals(value(fields, 'containedMetals')).lines
  );
  const [totalWmt, setTotalWmt] = useState(value(fields, 'totalWmt'));
  const [moisturePct, setMoisturePct] = useState(value(fields, 'moisturePct'));
  const [dmt, setDmt] = useState(value(fields, 'dmt'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = <T,>(rows: T[], set: (r: T[]) => void, i: number, patch: Partial<T>) =>
    set(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  async function save() {
    const next: Record<string, string> = {
      weightLines: normalised(formatWeightLines(weights), parseWeightLines, formatWeightLines),
      containedMetals: normalised(
        formatContainedMetals(metals),
        parseContainedMetals,
        formatContainedMetals
      ),
      totalWmt: plainFigure(totalWmt),
      moisturePct: plainFigure(moisturePct),
      dmt: plainFigure(dmt),
    };
    const problems = invoiceWeightProblems((name) => next[name]);
    if (problems.length > 0) {
      setError(problems.join(' '));
      return;
    }
    const values = Object.fromEntries(
      Object.entries(next).filter(([name, text]) => text !== value(fields, name))
    );
    if (Object.keys(values).length === 0) {
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/laimon/drafts/${encodeURIComponent(draftId)}/fields`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values }),
      });
      if (!res.ok) {
        setError('The weights could not be saved');
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  const off = disabled || busy;
  return (
    <section className="panel-form invoice-weights" aria-label="Weights and contained metals">
      <h2>Weights</h2>
      {weights.map((line, i) => (
        <div key={i} className="invoice-weights__row">
          <label>
            Container type
            <input
              value={line.containerType}
              disabled={off}
              onChange={(e) => update(weights, setWeights, i, { containerType: e.target.value })}
            />
          </label>
          <label>
            Unit
            <input
              value={line.unit}
              disabled={off}
              onChange={(e) => update(weights, setWeights, i, { unit: e.target.value })}
            />
          </label>
          <label>
            Wet weight
            <input
              value={line.wetWeight}
              disabled={off}
              onChange={(e) => update(weights, setWeights, i, { wetWeight: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="button"
            disabled={off}
            onClick={() => setWeights(weights.filter((_, n) => n !== i))}
          >
            Remove weight line {i + 1}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button"
        disabled={off}
        onClick={() => setWeights([...weights, { containerType: '', unit: 'WMT', wetWeight: '' }])}
      >
        + Add weight line
      </button>
      <div className="invoice-weights__row">
        <label>
          Total wet weight (WMT)
          <input value={totalWmt} disabled={off} onChange={(e) => setTotalWmt(e.target.value)} />
        </label>
        <label>
          Moisture (% H2O)
          <input
            value={moisturePct}
            disabled={off}
            onChange={(e) => setMoisturePct(e.target.value)}
          />
        </label>
        <label>
          Dry weight (DMT)
          <input value={dmt} disabled={off} onChange={(e) => setDmt(e.target.value)} />
        </label>
      </div>
      <h2>Contained metals</h2>
      {metals.map((line, i) => (
        <div key={i} className="invoice-weights__row">
          <label>
            Element
            <input
              value={line.element}
              disabled={off}
              onChange={(e) => update(metals, setMetals, i, { element: e.target.value })}
            />
          </label>
          <label>
            Grade (%)
            <input
              value={line.gradePct}
              disabled={off}
              onChange={(e) => update(metals, setMetals, i, { gradePct: e.target.value })}
            />
          </label>
          <label>
            Contained quantity
            <input
              value={line.quantity}
              disabled={off}
              onChange={(e) => update(metals, setMetals, i, { quantity: e.target.value })}
            />
          </label>
          <label>
            Quantity unit
            <input
              value={line.unit}
              disabled={off}
              onChange={(e) => update(metals, setMetals, i, { unit: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="button"
            disabled={off}
            onClick={() => setMetals(metals.filter((_, n) => n !== i))}
          >
            Remove metal line {i + 1}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button"
        disabled={off}
        onClick={() =>
          setMetals([...metals, { element: '', gradePct: '', quantity: '', unit: '' }])
        }
      >
        + Add contained metal
      </button>
      <button type="button" className="button" disabled={off} onClick={() => void save()}>
        Save weights
      </button>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
