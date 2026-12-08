/** Shared display formats. Dates are shown as 08 Dec 2026, never as 08/12/2026. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * An ISO date (YYYY-MM-DD) or timestamp as "08 Dec 2026". Read in UTC, so the day never depends on the
 * browser's time zone. Anything that is not a date comes back unchanged.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value);
  if (iso) return `${iso[3]} ${MONTHS[Number(iso[2]) - 1] ?? '???'} ${iso[1]}`;
  return value;
}

/**
 * "08 Dec 2026" (also "8 december 2026") or an ISO date, as an ISO date; null when it is neither or
 * not a real day.
 */
export function parseDisplayDate(text: string): string | null {
  const t = text.trim();
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const shown = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})$/.exec(t);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (shown) {
    const name = (shown[2] ?? '').toLowerCase();
    const index = MONTHS.findIndex((m) => name.startsWith(m.toLowerCase()));
    if (index < 0) return null;
    [year, month, day] = [Number(shown[3]), index + 1, Number(shown[1])];
  } else {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const pad = (n: number, size: number) => String(n).padStart(size, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** A decimal string with thousands separators ("151625.5" -> "151,625.5"); text, so nothing is rounded. */
export function formatNumber(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(value);
  if (!m) return value;
  return `${m[1]}${(m[2] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${m[3] ?? ''}`;
}
