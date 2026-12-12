import { useState } from 'react';
import {
  data,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { holidayInput, weekdaysInput } from '../calendars/inputs';
import { CalendarCard } from '../calendars/CalendarCard';
import { pickSource } from '../calendars/count-days';
import { COUNT_FROM_ID, COUNT_STRIP_ID, CountDaysStrip } from '../calendars/CountDaysStrip';
import type { CalendarChange, ReferenceCalendar } from '../calendars/types';
import { localToday } from '../posting/dates';
import { PageHeader } from '../ui/PageHeader';
import { parseForm } from '../utils/forms';
import { api } from '../web/api';

export const handle = { title: 'Calendars · Settings · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const { calendars, isAdmin } = await api.get<{
    calendars: ReferenceCalendar[];
    isAdmin: boolean;
  }>('/calendars');
  const { changes } = await api.get<{ changes: CalendarChange[] }>('/calendars/changes');
  // ?source=<reference id> preselects the strip's price source (unknown: the first one).
  const source = pickSource(calendars, new URL(request.url).searchParams.get('source'));
  return { calendars, changes, isAdmin, source };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  const referenceId = form.get('referenceId');
  if (typeof referenceId !== 'string') throw data('Not found', { status: 404 });
  const base = `/calendars/${encodeURIComponent(referenceId)}`;
  let result;
  if (intent === 'weekdays') {
    const parsed = weekdaysInput.safeParse({ weekdays: form.getAll('weekday') });
    if (!parsed.success) {
      return {
        referenceId,
        errors: { weekdays: parsed.error.issues[0]?.message ?? 'Invalid' },
      };
    }
    result = await api.put(`${base}/weekdays`, parsed.data);
  } else if (intent === 'add-holiday') {
    const parsed = parseForm(holidayInput, form);
    if (!parsed.ok) return { referenceId, errors: parsed.errors };
    result = await api.post(`${base}/holidays`, parsed.data);
  } else if (intent === 'remove-holiday') {
    const date = form.get('date');
    if (typeof date !== 'string') throw data('Not found', { status: 404 });
    result = await api.del(`${base}/holidays/${encodeURIComponent(date)}`);
  } else {
    throw data('Unknown action', { status: 400 });
  }
  if (!result.ok) return { referenceId, errors: result.errors };
  return { ok: true as const };
}

export default function Calendars() {
  const { calendars, changes, isAdmin, source } = useLoaderData<typeof loader>();
  const [sourceId, setSourceId] = useState(source);
  const [today] = useState(() => localToday());

  /** A source card's "Count days": select it, keep the dates, bring the strip into view, focus From. */
  function countFor(referenceId: string) {
    setSourceId(referenceId);
    document.getElementById(COUNT_STRIP_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById(COUNT_FROM_ID)?.focus({ preventScroll: true });
  }

  return (
    <>
      <PageHeader eyebrow="Settings" title="Calendars">
        The weekdays on which each price source publishes, and its holidays. The publication days
        decide how many hedging lines a pricing period gets.
      </PageHeader>

      <CountDaysStrip
        calendars={calendars}
        sourceId={sourceId}
        onSourceChange={setSourceId}
        today={today}
      />

      <div className="calendars">
        {calendars.map((calendar) => (
          <CalendarCard
            key={calendar.referenceId}
            calendar={calendar}
            isAdmin={isAdmin}
            changes={changes}
            onCount={countFor}
          />
        ))}
      </div>
    </>
  );
}
