/**
 * The visible window of the price chart: a range of ISO dates, set by a preset or by dragging.
 * Pure and browser-safe. Dates are handled as UTC days so time zones never move a point.
 */
export const PRESETS = ['1M', '3M', '6M', '1Y', 'all'] as const;
export type Preset = (typeof PRESETS)[number];

/** The window the chart opens on. */
export const DEFAULT_PRESET: Preset = '3M';

export interface ChartWindow {
  /** First visible date (ISO). */
  from: string;
  /** Last visible date (ISO). */
  to: string;
}

const DAY_MS = 86_400_000;

export function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

export function isoFromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** `date` moved back by whole months; a day that does not exist in the target month becomes its last day. */
export function monthsBefore(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** The first day of every month that starts inside [from, to] (a window starting on the 1st excludes its own start). */
export function monthStarts(from: string, to: string): string[] {
  const starts: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  for (;;) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > to) return starts;
    starts.push(iso);
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
}

const MONTHS: Record<Exclude<Preset, 'all'>, number> = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 };

/** The window of a preset, counted back from the latest price; "all" covers every price. */
export function presetWindow(preset: Preset, first: string, last: string): ChartWindow {
  if (preset === 'all') return { from: first, to: last };
  return { from: monthsBefore(last, MONTHS[preset]), to: last };
}

/**
 * Shift the window by `days` (positive = later), keeping its length and staying inside the
 * data's range [first, last]. A window longer than the range shows the whole range.
 */
export function panWindow(
  window: ChartWindow,
  days: number,
  first: string,
  last: string
): ChartWindow {
  const length = dayNumber(window.to) - dayNumber(window.from);
  const min = dayNumber(first);
  const max = dayNumber(last);
  if (length >= max - min) return { from: first, to: last };
  const from = Math.min(Math.max(dayNumber(window.from) + Math.round(days), min), max - length);
  return { from: isoFromDay(from), to: isoFromDay(from + length) };
}
