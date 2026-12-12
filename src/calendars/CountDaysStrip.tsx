import { useState } from 'react';
import { DateInput } from '../ui/DateInput';
import { countDays } from './count-days';
import type { ReferenceCalendar } from './types';

/** The strip's own ids: a source card's "Count days" scrolls to the strip and focuses From. */
export const COUNT_STRIP_ID = 'count-publication-days';
export const COUNT_FROM_ID = 'count-publication-days-from';

/**
 * Count publication days: one compact card at the top of Settings > Calendars. Price source, From
 * and To on one row with the result; the result follows every change (no button).
 */
export function CountDaysStrip({
  calendars,
  sourceId,
  onSourceChange,
  today,
}: {
  calendars: ReferenceCalendar[];
  sourceId: string;
  onSourceChange: (referenceId: string) => void;
  /** ISO date both dates start with. */
  today: string;
}) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const calendar = calendars.find((c) => c.referenceId === sourceId) ?? calendars[0];
  const result = calendar ? countDays(calendar, from, to) : null;

  return (
    <section
      id={COUNT_STRIP_ID}
      className="panel-card count-strip"
      aria-labelledby={`${COUNT_STRIP_ID}-title`}
    >
      <h2 id={`${COUNT_STRIP_ID}-title`}>Count publication days</h2>
      {calendars.length === 0 ? (
        <p className="muted">No active price source yet.</p>
      ) : (
        <div className="count-strip__row">
          <div className="field count-strip__source">
            <label htmlFor={`${COUNT_STRIP_ID}-source`}>Price source</label>
            <select
              id={`${COUNT_STRIP_ID}-source`}
              value={calendar?.referenceId ?? ''}
              onChange={(e) => onSourceChange(e.target.value)}
            >
              {calendars.map((c) => (
                <option key={c.referenceId} value={c.referenceId}>
                  {c.referenceName}
                </option>
              ))}
            </select>
          </div>
          <div className="field count-strip__date">
            <label htmlFor={COUNT_FROM_ID}>From</label>
            <DateInput
              id={COUNT_FROM_ID}
              name="from"
              defaultValue={today}
              onValueChange={setFrom}
            />
          </div>
          <div className="field count-strip__date">
            <label htmlFor={`${COUNT_STRIP_ID}-to`}>To</label>
            <DateInput
              id={`${COUNT_STRIP_ID}-to`}
              name="to"
              defaultValue={today}
              onValueChange={setTo}
            />
          </div>
          <output
            className={
              result && !result.ok
                ? 'count-strip__result count-strip__result--error'
                : 'count-strip__result'
            }
            aria-live="polite"
          >
            {result?.ok ? (
              <>
                <span className="count-strip__days">{result.text}</span>
                <span className="count-strip__note">{result.note}</span>
              </>
            ) : (
              <span className="count-strip__message">{result?.message}</span>
            )}
          </output>
        </div>
      )}
    </section>
  );
}
