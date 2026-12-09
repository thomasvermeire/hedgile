import { useId, useState } from 'react';
import { analysisBases, type AnalysisLine } from './materials';

/**
 * The typical analysis as a table: element, basis and typical %, one row each, with Remove and
 * "+ Add element". Submitted as JSON in the hidden field `typicalAnalysis`. `addTo` is where the
 * add button goes (the card footer, left of Cancel and Save), so it is handed back to the card.
 */
export function useTypicalAnalysis(initial: AnalysisLine[]) {
  const [lines, setLines] = useState<AnalysisLine[]>(initial);
  return {
    lines,
    change: (i: number, patch: Partial<AnalysisLine>) =>
      setLines((all) => all.map((l, j) => (j === i ? { ...l, ...patch } : l))),
    remove: (i: number) => setLines((all) => all.filter((_, j) => j !== i)),
    reset: () => setLines(initial),
    add: () => setLines((all) => [...all, { element: '', percentage: '', basis: 'NDW' }]),
  };
}

export type TypicalAnalysisState = ReturnType<typeof useTypicalAnalysis>;

export function TypicalAnalysisTable({
  state,
  error,
}: {
  state: TypicalAnalysisState;
  error?: string | undefined;
}) {
  const id = useId();
  const { lines, change, remove } = state;
  return (
    <div className="mdr-table-wrap">
      <input type="hidden" name="typicalAnalysis" value={JSON.stringify(lines)} />
      <table className="mdr-table">
        <thead>
          <tr>
            <th>Element</th>
            <th>Basis</th>
            <th>Typical %</th>
            <th className="mdr-table__action">
              <span className="visually-hidden">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              <td>
                <input
                  aria-label={`Element ${i + 1}`}
                  value={line.element}
                  placeholder="e.g. Ni"
                  onChange={(e) => change(i, { element: e.target.value })}
                />
              </td>
              <td>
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
              </td>
              <td>
                <input
                  aria-label={`Percentage ${i + 1}`}
                  value={line.percentage}
                  placeholder="e.g. 99.8"
                  inputMode="decimal"
                  onChange={(e) => change(i, { percentage: e.target.value })}
                />
              </td>
              <td className="mdr-table__action">
                <button
                  type="button"
                  className="mdr-button"
                  aria-label={`Remove ${line.element || `element ${i + 1}`}`}
                  onClick={() => remove(i)}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {lines.length === 0 && <p className="muted">No elements yet. Use + Add element.</p>}
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
