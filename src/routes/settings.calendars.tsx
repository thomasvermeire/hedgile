import {
  data,
  Form,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { holidayInput, rangeInput, weekdaysInput } from '../calendars/inputs';
import { CalendarCard } from '../calendars/CalendarCard';
import type { CalendarChange, ReferenceCalendar } from '../calendars/types';
import { PageHeader } from '../ui/PageHeader';
import { Field } from '../ui/Field';
import { parseForm } from '../utils/forms';
import { api } from '../web/api';

interface CountResult {
  from: string;
  to: string;
  counts: { referenceId: string; days: number }[];
}

export const handle = { title: 'Calendars · Settings · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const { calendars, isAdmin } = await api.get<{
    calendars: ReferenceCalendar[];
    isAdmin: boolean;
  }>('/calendars');
  const { changes } = await api.get<{ changes: CalendarChange[] }>('/calendars/changes');
  const url = new URL(request.url);
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  let check: CountResult | null = null;
  const checkErrors: Partial<Record<string, string>> = {};
  if (from !== null || to !== null) {
    const parsed = rangeInput.safeParse({ from: from ?? '', to: to ?? '' });
    if (parsed.success) {
      check = await api.get<CountResult>(
        `/calendars/count?from=${encodeURIComponent(parsed.data.from)}&to=${encodeURIComponent(parsed.data.to)}`
      );
    } else {
      for (const issue of parsed.error.issues) {
        checkErrors[String(issue.path[0])] ??= issue.message;
      }
    }
  }
  return {
    calendars,
    changes,
    isAdmin,
    from: from ?? '',
    to: to ?? '',
    check,
    checkErrors,
  };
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
  const { calendars, changes, from, to, isAdmin, check, checkErrors } =
    useLoaderData<typeof loader>();

  return (
    <>
      <PageHeader eyebrow="Settings" title="Calendars">
        The weekdays on which each price source publishes, and its holidays. The publication days
        decide how many hedging lines a pricing period gets.
      </PageHeader>

      <div className="calendars">
        {calendars.map((calendar) => (
          <CalendarCard
            key={calendar.referenceId}
            calendar={calendar}
            isAdmin={isAdmin}
            changes={changes}
          />
        ))}
      </div>

      <section className="panel-form calendar-check" aria-label="Publishing days checker">
        <h2>Publishing days between two dates</h2>
        <Form method="get">
          <Field
            label="From"
            name="from"
            type="date"
            defaultValue={from}
            error={checkErrors.from}
          />
          <Field label="To" name="to" type="date" defaultValue={to} error={checkErrors.to} />
          <div className="form-actions">
            <button type="submit" className="button button--primary">
              Count days
            </button>
          </div>
        </Form>
        {check && (
          <table className="calendar-check__result">
            <caption>
              {check.from} to {check.to}, both included
            </caption>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Publishing days</th>
              </tr>
            </thead>
            <tbody>
              {calendars.map((calendar) => (
                <tr key={calendar.referenceId}>
                  <th scope="row">{calendar.referenceName}</th>
                  <td>{check.counts.find((c) => c.referenceId === calendar.referenceId)?.days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
