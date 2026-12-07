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
