import { useEffect, useRef, useState } from 'react';
import { COMPARE_ANCHOR } from './document-state';
import type { Comparison, ReadingInfo } from './readings';

interface Props {
  draftId: string;
  comparison: Comparison | null;
  readings: ReadingInfo[];
  /** Field name -> label. */
  fieldLabels: Record<string, string>;
  disabled?: boolean;
  /** Called after the server saved an acceptance, so the page loads the draft again. */
  onChanged: () => void;
}

const SOURCE_LABELS: Record<ReadingInfo['source'], string> = {
  claude: 'Claude',
  laimon: 'Laimon',
  person: 'a person',
};

const stamp = (iso: string) => iso.slice(0, 16).replace('T', ' ');

function Value({ value }: { value: string | null }) {
  return value === null ? <span className="muted">not found</span> : <>{value}</>;
}

/**
 * The reading versions of a draft and, when the latest reading changed something, old against new for
 * every changed field. A value the person typed by hand stays until they accept the new one (one field or
 * all); the others already took the new reading and are listed so the person sees what moved.
 */
export function ReadingCompare({
  draftId,
  comparison,
  readings,
  fieldLabels,
  disabled,
  onChanged,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const hasReadings = readings.length > 0;
  // "Review changes" on the document page links here: bring the comparison into view.
  useEffect(() => {
    if (hasReadings && window.location.hash === `#${COMPARE_ANCHOR}`) {
      section.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [hasReadings]);
  if (!hasReadings) return null;
  const changes = comparison?.changes ?? [];
  const pending = changes.filter((c) => !c.applied);

  async function accept(body: { fields: string[] } | { all: true }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/laimon/drafts/${encodeURIComponent(draftId)}/accept`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const answer = (await res.json().catch(() => null)) as {
          issues?: Record<string, string>;
        } | null;
        setError(answer?.issues?.form ?? 'The value could not be accepted');
        return;
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      ref={section}
      id={COMPARE_ANCHOR}
      className="panel-form readings"
      aria-label="Readings of this document"
    >
      <h2>Readings</h2>
      <ol className="readings__versions">
        {readings.map((r) => (
          <li key={r.version}>
            Version {r.version} · {SOURCE_LABELS[r.source]}
            {r.readBy ? ` for ${r.readBy}` : ''} · {stamp(r.createdAt)}
            {' · '}
            {r.rules.length === 0
              ? 'no rules in force'
              : `${r.rules.length} ${r.rules.length === 1 ? 'rule' : 'rules'} in force`}
            {r.rules.length > 0 && (
              <ul className="readings__rules">
                {r.rules.map((rule) => (
                  <li key={rule.id}>{rule.instruction}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {comparison && (
        <>
          <h3>Changed in version {comparison.version}</h3>
          {changes.length === 0 ? (
            <p className="muted">The new reading holds the same values as before.</p>
          ) : (
            <table className="readings__table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Old</th>
                  <th>New</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {changes.map((c) => {
                  const label = fieldLabels[c.field] ?? c.field;
                  return (
                    <tr key={c.field}>
                      <td>{label}</td>
                      <td>
                        <Value value={c.oldValue} />
                      </td>
                      <td>
                        <Value value={c.newValue} />
                      </td>
                      <td>
                        {c.applied ? (
                          <span className="muted">New value taken</span>
                        ) : (
                          <>
                            <span className="muted">Your edit is kept </span>
                            <button
                              type="button"
                              className="button"
                              aria-label={`Accept new value of ${label}`}
                              disabled={disabled || busy}
                              onClick={() => void accept({ fields: [c.field] })}
                            >
                              Accept
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {pending.length > 0 && (
            <button
              type="button"
              className="button button--primary"
              disabled={disabled || busy}
              onClick={() => void accept({ all: true })}
            >
              Accept all
            </button>
          )}
          {error && <p className="field__error">{error}</p>}
        </>
      )}
    </section>
  );
}
