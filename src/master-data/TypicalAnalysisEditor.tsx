import { useId, useState } from 'react';
import { analysisBases, type AnalysisLine } from './materials';

/** Editable typical analysis lines; submitted as JSON in the hidden field `typicalAnalysis`. */
export function TypicalAnalysisEditor({
  initial,
  error,
}: {
  initial: AnalysisLine[];
  error?: string | undefined;
}) {
  const id = useId();
  const [lines, setLines] = useState<AnalysisLine[]>(initial);
  const change = (i: number, patch: Partial<AnalysisLine>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <fieldset className="field">
      <legend>Typical analysis (stage TA)</legend>
      <input type="hidden" name="typicalAnalysis" value={JSON.stringify(lines)} />
      {lines.map((line, i) => (
        <div key={i} className="form-actions">
          <input
            aria-label={`Element ${i + 1}`}
            value={line.element}
            placeholder="Ni"
            onChange={(e) => change(i, { element: e.target.value })}
          />
          <input
            aria-label={`Percentage ${i + 1}`}
            value={line.percentage}
            placeholder="40"
            inputMode="decimal"
            onChange={(e) => change(i, { percentage: e.target.value })}
          />
          <select
            aria-label={`Basis ${i + 1}`}
            value={line.basis}
            onChange={(e) => change(i, { basis: e.target.value === 'NWW' ? 'NWW' : 'NDW' })}
          >
            {analysisBases.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button"
            onClick={() => setLines(lines.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button"
        onClick={() => setLines([...lines, { element: '', percentage: '', basis: 'NDW' }])}
      >
        Add element
      </button>
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </fieldset>
  );
}
