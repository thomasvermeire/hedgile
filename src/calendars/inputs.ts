import { z } from 'zod';
import { isIsoDate } from '../posting/dates.js';

export const weekdaysInput = z.object({
  weekdays: z
    .array(z.coerce.number().int().min(1).max(7))
    .min(1, 'Choose at least one weekday')
    .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
});

export const holidayInput = z.object({
  date: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
  name: z
    .string()
    .trim()
    .max(100)
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type HolidayInput = z.infer<typeof holidayInput>;

/** The most days the publishing-days checker accepts. */
export const MAX_CHECK_DAYS = 3660;

export const rangeInput = z
  .object({
    from: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    to: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
  })
  .superRefine((value, ctx) => {
    if (!isIsoDate(value.from) || !isIsoDate(value.to)) return;
    if (value.from > value.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'The end date is before the start' });
    } else if (Date.parse(value.to) - Date.parse(value.from) > MAX_CHECK_DAYS * 86_400_000) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'Choose a range of at most 10 years' });
    }
  });

/** The weekday set after clicking `day`: switched on when off and the other way round. */
export function toggleWeekday(current: readonly number[], day: number): number[] {
  const set = new Set(current);
  if (set.has(day)) set.delete(day);
  else set.add(day);
  return [...set].sort((a, b) => a - b);
}
