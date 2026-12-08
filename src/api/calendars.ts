import { Hono } from 'hono';
import {
  addHoliday,
  getCalendar,
  HolidayExistsError,
  listCalendarChanges,
  listCalendars,
  removeHoliday,
  setWeekdays,
} from '../calendars/calendars.server.js';
import { holidayInput, rangeInput, weekdaysInput } from '../calendars/inputs.js';
import { countPublicationDays } from '../calendars/publication-days.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson, parseQuery } from '../server/validate.js';

const api = new Hono<AppEnv>();

/** The calendar of every active reference, and whether the caller is an admin. */
api.get('/', async (c) => {
  return c.json({
    calendars: await listCalendars(c.var.tenant),
    isAdmin: c.var.tenant.role === 'admin',
  });
});

/** The latest calendar changes (weekdays, holidays): who, when, old and new value. */
api.get('/changes', async (c) => {
  return c.json({ changes: await listCalendarChanges(c.var.tenant) });
});

/**
 * Publishing days between two dates, both included: `?from=YYYY-MM-DD&to=YYYY-MM-DD`.
 * With `referenceId` one reference is counted, otherwise every active reference.
 * 200 `{ from, to, counts: [{ referenceId, days }] }`; 400 on a bad range.
 */
api.get('/count', async (c) => {
  const { from, to } = parseQuery(c, rangeInput);
  const referenceId = new URL(c.req.url).searchParams.get('referenceId');
  const calendars = referenceId
    ? [await getCalendar(c.var.tenant, referenceId)]
    : await listCalendars(c.var.tenant);
  const counts = calendars.map((calendar) => {
    if (!calendar) throw notFound();
    return { referenceId: calendar.referenceId, days: countPublicationDays(calendar, from, to) };
  });
  return c.json({ from, to, counts });
});

/** One reference's calendar. */
api.get('/:referenceId', async (c) => {
  const calendar = await getCalendar(c.var.tenant, c.req.param('referenceId'));
  if (!calendar) throw notFound();
  return c.json({ calendar });
});

/** Admin only. Body `{ weekdays: number[] }` (ISO weekdays 1 to 7, at least one). */
api.put('/:referenceId/weekdays', async (c) => {
  const input = await parseJson(c, weekdaysInput);
  if (!(await setWeekdays(c.var.tenant, c.req.param('referenceId'), input))) throw notFound();
  return c.json({ ok: true });
});

/** Admin only. Body `{ date, name? }`. 201 `{ ok }`; 400 on `date` when it is already a holiday. */
api.post('/:referenceId/holidays', async (c) => {
  const input = await parseJson(c, holidayInput);
  try {
    if (!(await addHoliday(c.var.tenant, c.req.param('referenceId'), input))) throw notFound();
  } catch (error) {
    if (error instanceof HolidayExistsError) badRequest('date', error.message);
    throw error;
  }
  return c.json({ ok: true }, 201);
});

/** Admin only. */
api.delete('/:referenceId/holidays/:date', async (c) => {
  if (!(await removeHoliday(c.var.tenant, c.req.param('referenceId'), c.req.param('date')))) {
    throw notFound();
  }
  return c.json({ ok: true });
});

export default api;
