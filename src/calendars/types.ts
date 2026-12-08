import type { PublicationCalendar } from './publication-days.js';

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

/** One calendar change from the audit trail (who, when, old and new value in `details`). */
export interface CalendarChange {
  id: string;
  referenceId: string;
  action: string;
  at: string;
  userName: string | null;
  userEmail: string | null;
  details: Record<string, unknown> | null;
}
