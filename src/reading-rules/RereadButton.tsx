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
  /** The PDF was replaced: the new one is being read, or waits for Claude (kept by the page). */
  started?: RereadStarted | null;
}

type Answer =
  { mode: 'laimon'; version: number; changed: number } | { mode: 'claude'; sentence: string };

/** A reading started by replacing the PDF, and how many readings the draft had before it. */
export interface RereadStarted {
  answer: Answer | { mode: 'failed'; error: string };
  readingsBefore: number;
}

/**
 * The `reread` of the answer to attaching a PDF (`POST /api/laimon/drafts/:id/file`), or null when the
 * new PDF needs no reading (a first PDF, or a document nobody has read yet).
 */
export function rereadAfterReplace(
  result: Record<string, unknown>,
  readingsBefore: number
): RereadStarted | null {
  const reread = result.reread as Record<string, unknown> | null | undefined;
  if (!reread) return null;
  if (reread.mode === 'laimon') {
    return {
      answer: { mode: 'laimon', version: Number(reread.version), changed: Number(reread.changed) },
      readingsBefore,
    };
  }
  if (reread.mode === 'claude' && typeof reread.sentence === 'string') {
    return { answer: { mode: 'claude', sentence: reread.sentence }, readingsBefore };
  }
  return {
    answer: {
      mode: 'failed',
      error: typeof reread.error === 'string' ? reread.error : 'The new PDF could not be read',
    },
    readingsBefore,
  };
}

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
  started = null,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(startedError(started));
  const [answer, setAnswer] = useState<Answer | null>(startedAnswer(started));
  const [waitingFrom, setWaitingFrom] = useState<number | null>(startedWait(started));
  const [seenStart, setSeenStart] = useState(started);
  const [afterReplace, setAfterReplace] = useState(started !== null);
  const waiting = waitingFrom !== null && readingCount <= waitingFrom;

  // A replaced PDF starts a reading from outside this button: show it as if the button was pressed
  if (seenStart !== started) {
    setSeenStart(started);
    if (started) {
      setAnswer(startedAnswer(started));
      setError(startedError(started));
      setWaitingFrom(startedWait(started));
      setAfterReplace(true);
    }
  }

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
      setAfterReplace(false);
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
      {afterReplace && answer && (
        <p className="notice">
          You replaced the PDF, so the values are read again from the new one.
        </p>
      )}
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
            Laimon is not set up here, so ask Claude (with the Hedgile connector on) to read{' '}
            {afterReplace ? 'the new PDF:' : 'it again:'}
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

function startedAnswer(started: RereadStarted | null): Answer | null {
  return started && started.answer.mode !== 'failed' ? started.answer : null;
}

function startedError(started: RereadStarted | null): string | null {
  return started?.answer.mode === 'failed' ? started.answer.error : null;
}

function startedWait(started: RereadStarted | null): number | null {
  return started?.answer.mode === 'claude' ? started.readingsBefore : null;
}
