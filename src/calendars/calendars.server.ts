import type { z } from 'zod';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import { weekdaysInput, type HolidayInput } from './inputs.js';
import { parseWeekdays, type PublicationCalendar } from './publication-days.js';

export { holidayInput, weekdaysInput } from './inputs.js';
export type { HolidayInput } from './inputs.js';

export interface Holiday {
  date: string;
  name: string | null;
}

export interface ReferenceCalendar extends PublicationCalendar {
  referenceId: string;
  referenceName: string;
  metal: string;
  weekdays: number[];
  holidays: string[];
  /** The holidays with their names, ascending by date. */
  holidayList: Holiday[];
}

export class HolidayExistsError extends Error {
  constructor() {
    super('This date is already a holiday');
    this.name = 'HolidayExistsError';
  }
}

interface CalendarRow {
  referenceId: string;
  referenceName: string;
  metal: string;
  weekdays: string | null;
}

const calendarSelect = `SELECT r.id AS "referenceId", r.name AS "referenceName", r.metal AS metal,
         c.weekdays AS weekdays
       FROM metal_references r
       LEFT JOIN publication_calendars c
         ON c.metal_reference_id = r.id AND c.organisation_id = r.organisation_id
       WHERE r.organisation_id = $1`;

async function withHolidays(tenant: Tenant, rows: CalendarRow[]): Promise<ReferenceCalendar[]> {
  const results = await tenant.db.query<Holiday & { referenceId: string }>(
    `SELECT c.metal_reference_id AS "referenceId", h.date AS date, h.name AS name
       FROM publication_holidays h
       JOIN publication_calendars c ON c.id = h.calendar_id AND c.organisation_id = h.organisation_id
      WHERE h.organisation_id = $1
      ORDER BY h.date`,
    [tenant.organisationId]
  );
  return rows.map((row) => {
    const holidayList = results
      .filter((h) => h.referenceId === row.referenceId)
      .map(({ date, name }) => ({ date, name }));
    return {
      referenceId: row.referenceId,
      referenceName: row.referenceName,
      metal: row.metal,
      weekdays: row.weekdays ? parseWeekdays(row.weekdays) : [],
      holidays: holidayList.map((h) => h.date),
      holidayList,
    };
  });
}

/** The calendar of every active metal reference of the organisation (empty until one is set). */
export async function listCalendars(tenant: Tenant): Promise<ReferenceCalendar[]> {
  const rows = await tenant.db.query<CalendarRow>(
    `${calendarSelect} AND r.active = TRUE ORDER BY r.metal, r.name`,
    [tenant.organisationId]
  );
  return withHolidays(tenant, rows);
}

/** One reference's calendar; null when the reference is not in this organisation. */
export async function getCalendar(
  tenant: Tenant,
  referenceId: string
): Promise<ReferenceCalendar | null> {
  const row = await tenant.db.first<CalendarRow>(`${calendarSelect} AND r.id = $2`, [
    tenant.organisationId,
    referenceId,
  ]);
  if (!row) return null;
  const [calendar] = await withHolidays(tenant, [row]);
  return calendar ?? null;
}

async function referenceExists(tenant: Tenant, referenceId: string): Promise<boolean> {
  const row = await tenant.db.first(
    'SELECT 1 FROM metal_references WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, referenceId]
  );
  return row !== null;
}

/** Creates the reference's calendar row if it has none yet (inside a batch). */
function ensureCalendar(tenant: Tenant, referenceId: string): Statement {
  return sql(
    `INSERT INTO publication_calendars (id, organisation_id, metal_reference_id, weekdays)
     VALUES ($1, $2, $3, '')
     ON CONFLICT DO NOTHING`,
    newId('cal'),
    tenant.organisationId,
    referenceId
  );
}

/** Admin only. Returns false when the reference is not in this organisation. */
export async function setWeekdays(
  tenant: Tenant,
  referenceId: string,
  input: z.infer<typeof weekdaysInput>
): Promise<boolean> {
  requireAdmin(tenant);
  if (!(await referenceExists(tenant, referenceId))) return false;
  const weekdays = input.weekdays.join(',');
  await tenant.db.batch([
    ensureCalendar(tenant, referenceId),
    sql(
      'UPDATE publication_calendars SET weekdays = $1 WHERE organisation_id = $2 AND metal_reference_id = $3',
      weekdays,
      tenant.organisationId,
      referenceId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'calendar.weekdays_changed',
      objectType: 'metal_reference',
      objectId: referenceId,
      details: { weekdays: input.weekdays },
    }),
  ]);
  return true;
}

/**
 * Admin only. Returns false when the reference is not in this organisation;
 * throws HolidayExistsError when the date is already a holiday.
 */
export async function addHoliday(
  tenant: Tenant,
  referenceId: string,
  input: HolidayInput
): Promise<boolean> {
  requireAdmin(tenant);
  const calendar = await getCalendar(tenant, referenceId);
  if (!calendar) return false;
  if (calendar.holidays.includes(input.date)) throw new HolidayExistsError();
  await tenant.db.batch([
    ensureCalendar(tenant, referenceId),
    sql(
      `INSERT INTO publication_holidays (id, organisation_id, calendar_id, date, name)
       SELECT $1, organisation_id, id, $2, $3 FROM publication_calendars
        WHERE organisation_id = $4 AND metal_reference_id = $5`,
      newId('hol'),
      input.date,
      input.name,
      tenant.organisationId,
      referenceId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'calendar.holiday_added',
      objectType: 'metal_reference',
      objectId: referenceId,
      details: { date: input.date, name: input.name },
    }),
  ]);
  return true;
}

/** Admin only. Returns false when the reference or the holiday is not in this organisation. */
export async function removeHoliday(
  tenant: Tenant,
  referenceId: string,
  date: string
): Promise<boolean> {
  requireAdmin(tenant);
  const calendar = await getCalendar(tenant, referenceId);
  if (!calendar?.holidays.includes(date)) return false;
  await tenant.db.batch([
    sql(
      `DELETE FROM publication_holidays
        WHERE organisation_id = $1 AND date = $2
          AND calendar_id IN (SELECT id FROM publication_calendars
                               WHERE organisation_id = $3 AND metal_reference_id = $4)`,
      tenant.organisationId,
      date,
      tenant.organisationId,
      referenceId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'calendar.holiday_removed',
      objectType: 'metal_reference',
      objectId: referenceId,
      details: { date },
    }),
  ]);
  return true;
}
