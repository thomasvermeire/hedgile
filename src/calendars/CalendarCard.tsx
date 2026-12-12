import { CalendarDays, X } from 'lucide-react';
import { useFetcher } from 'react-router';
import { Field } from '../ui/Field';
import { toggleWeekday } from './inputs';
import { WEEKDAY_LABELS } from './publication-days';
import type { CalendarChange, ReferenceCalendar } from './types';

/** What a calendar action answers a fetcher with. */
export interface SaveResult {
  ok?: true;
  errors?: Partial<Record<string, string>>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "5 days a week · 8 holidays". */
export function calendarSummary(calendar: Pick<ReferenceCalendar, 'weekdays' | 'holidays'>) {
  return `${plural(calendar.weekdays.length, 'day', 'days')} a week · ${plural(calendar.holidays.length, 'holiday', 'holidays')}`;
}

const dayNames = (days: unknown) =>
  Array.isArray(days) && days.length > 0
    ? days.map((d) => WEEKDAY_LABELS[Number(d) - 1]).join(', ')
    : 'none';

/** One line for a change in Recent changes: what changed, from what to what. */
export function describeChange(change: CalendarChange): string {
  const d = change.details ?? {};
  switch (change.action) {
    case 'calendar.weekdays_changed':
      return `Publication days: ${dayNames(d.oldWeekdays)} → ${dayNames(d.weekdays)}`;
    case 'calendar.holiday_added':
      return `Holiday added: ${String(d.date)}${d.name ? ` (${String(d.name)})` : ''}`;
    case 'calendar.holiday_removed':
      return `Holiday removed: ${String(d.date)}`;
    default:
      return change.action;
  }
}

/** One full-width card per metal reference: publication days (toggles) beside its holidays. */
export function CalendarCard({
  calendar,
  isAdmin,
  changes = [],
  onCount,
}: {
  calendar: ReferenceCalendar;
  isAdmin: boolean;
  changes?: CalendarChange[];
  /** "Count days": select this source in the Count publication days strip. */
  onCount?: (referenceId: string) => void;
}) {
  const days = useFetcher<SaveResult>();
  const holidays = useFetcher<SaveResult>();
  // While a toggle is being saved, show the new set already.
  const pending = days.formData?.getAll('weekday').map(Number);
  const shown = pending ?? calendar.weekdays;
  const recent = changes.filter((c) => c.referenceId === calendar.referenceId).slice(0, 3);

  return (
    <section className="panel-card calendar-card" aria-label={calendar.referenceName}>
      <header className="calendar-card__head">
        <div>
          <h2>{calendar.referenceName}</h2>
          <p className="muted">{calendar.metal}</p>
        </div>
        <div className="calendar-card__actions">
          <span className="badge badge--summary">{calendarSummary(calendar)}</span>
          {onCount && (
            <button
              type="button"
              className="button calendar-card__count"
              aria-label={`Count publication days for ${calendar.referenceName}`}
              onClick={() => onCount(calendar.referenceId)}
            >
              <CalendarDays aria-hidden="true" size={16} />
              Count days
            </button>
          )}
        </div>
      </header>

      <div className="calendar-card__body">
        <div>
          <h3>Publishes on</h3>
          <div className="day-toggles" role="group" aria-label="Publishes on">
            {WEEKDAY_LABELS.map((label, index) => {
              const day = index + 1;
              const on = shown.includes(day);
              const next = toggleWeekday(shown, day);
              return (
                <days.Form method="post" key={label}>
                  <input type="hidden" name="intent" value="weekdays" />
                  <input type="hidden" name="referenceId" value={calendar.referenceId} />
                  {next.map((d) => (
                    <input key={d} type="hidden" name="weekday" value={d} />
                  ))}
                  <button
                    type="submit"
                    className="day-toggle"
                    aria-pressed={on}
                    disabled={!isAdmin || days.state !== 'idle'}
                  >
                    {label}
                  </button>
                </days.Form>
              );
            })}
          </div>
          {days.data?.errors?.weekdays && (
            <p className="field__error">{days.data.errors.weekdays}</p>
          )}
          {!isAdmin && <p className="muted">Only admins change publication days.</p>}

          <h3>Recent changes</h3>
          {recent.length === 0 ? (
            <p className="muted">No changes yet.</p>
          ) : (
            <ul className="calendar-card__changes">
              {recent.map((c) => (
                <li key={c.id}>
                  {describeChange(c)}
                  <span className="muted">
                    {' '}
                    · {c.userName ?? c.userEmail ?? 'Unknown'} ·{' '}
                    {c.at.slice(0, 16).replace('T', ' ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3>Holidays</h3>
          {calendar.holidayList.length === 0 ? (
            <p className="muted">No holidays.</p>
          ) : (
            <ul className="calendar__holidays">
              {calendar.holidayList.map((holiday) => (
                <li key={holiday.date}>
                  <span>
                    <time dateTime={holiday.date}>{holiday.date}</time>
                    {holiday.name && <span className="muted"> · {holiday.name}</span>}
                  </span>
                  {isAdmin && (
                    <holidays.Form method="post">
                      <input type="hidden" name="intent" value="remove-holiday" />
                      <input type="hidden" name="referenceId" value={calendar.referenceId} />
                      <input type="hidden" name="date" value={holiday.date} />
                      <button
                        type="submit"
                        className="icon-button"
                        aria-label={`Remove holiday ${holiday.date} from ${calendar.referenceName}`}
                        title="Remove holiday"
                      >
                        <X aria-hidden="true" size={16} />
                      </button>
                    </holidays.Form>
                  )}
                </li>
              ))}
            </ul>
          )}

          {isAdmin && (
            <holidays.Form
              method="post"
              className="calendar__add-row"
              key={calendar.holidayList.length}
            >
              <input type="hidden" name="intent" value="add-holiday" />
              <input type="hidden" name="referenceId" value={calendar.referenceId} />
              <Field
                label="Date"
                name="date"
                type="date"
                error={holidays.data?.errors?.date}
                required
              />
              <Field label="Name (optional)" name="name" error={holidays.data?.errors?.name} />
              <button type="submit" className="button">
                Add
              </button>
            </holidays.Form>
          )}
        </div>
      </div>
    </section>
  );
}
