import { useEffect, useState } from 'react';
import { api } from '../web/api';

interface Props {
  draftId: string;
  /** How many readings the draft has now: a new one arriving ends the wait for Claude. */
  readingCount: number;
  /** Laimon is set up: it reads the document here. Otherwise Claude does, on the person's ask. */
  laimonAvailable?: boolean;
  disabled?: boolean;
  /** Called after Hedgile read the document again, and while it waits for Claude, so the page loads again. */
  onChanged: () => void;
  /** How often the page looks for Claude's reading, in ms (a test passes a short one). */
  pollMs?: number;
}

type Answer =
  { mode: 'laimon'; version: number; changed: number } | { mode: 'claude'; sentence: string };

/**
 * Re-read with current rules. With Laimon configured, Hedgile reads the stored PDF again at once, as a new
 * reading version. Without it, the person asks Claude with the sentence shown here; the page then looks for
 * Claude's reading now and then, and the comparison appears when it arrives.
 */
export function RereadButton({
  draftId,
  readingCount,
  laimonAvailable = false,
  disabled,
  onChanged,
  pollMs = 4000,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [waitingFrom, setWaitingFrom] = useState<number | null>(null);
  const waiting = waitingFrom !== null && readingCount <= waitingFrom;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(onChanged, pollMs);
    return () => clearInterval(timer);
  }, [waiting, onChanged, pollMs]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<Answer>(`/laimon/drafts/${encodeURIComponent(draftId)}/reread`);
      if (!result.ok) {
        setError(Object.values(result.errors).join(' ') || 'The document could not be read again');
        return;
      }
      setAnswer(result.data);
      if (result.data.mode === 'claude') setWaitingFrom(readingCount);
      else onChanged();
    } catch {
      setError('The document could not be read again right now');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-form reread" aria-label="Read again">
      <h2>Read again</h2>
      <p className="muted">
        Reads this document again with the rules in force now
        {laimonAvailable ? ' (Laimon does it here)' : ' (you ask Claude, Laimon is not set up)'}.
        Values you changed by hand are kept until you accept the new ones.
      </p>
      <button
        type="button"
        className="button button--primary"
        disabled={disabled || busy}
        onClick={() => void start()}
      >
        Re-read with current rules
      </button>
      {answer?.mode === 'laimon' && (
        <p role="status">
          Read again as version {answer.version}
          {answer.changed === 0
            ? ': the same values as before.'
            : `: ${answer.changed} ${answer.changed === 1 ? 'value' : 'values'} changed, see Readings below.`}
        </p>
      )}
      {answer?.mode === 'claude' && (
        <div role="status">
          <p>
            Laimon is not set up here, so ask Claude (with the Hedgile connector on) to read it
            again:
          </p>
          <p>
            <code>{answer.sentence}</code>{' '}
            <button
              type="button"
              className="button"
              onClick={() => void navigator.clipboard?.writeText(answer.sentence)}
            >
              Copy
            </button>
          </p>
          <p className="muted">
            {waiting
              ? 'Waiting for the new reading. The comparison shows here when it arrives.'
              : 'The new reading arrived: see Readings below.'}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </section>
  );
}
