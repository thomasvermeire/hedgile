/**
 * The price file: the layout of the Excel "Metal Quote Table" as a delimited text file (CSV).
 * One row per date, a `Date` column and one column per metal reference, headed by the reference's
 * name and its unit, e.g. `LME Nickel Cash Settlement (USD/t)`. A date the reference has no price for
 * is an empty cell. Pure: no database, no clock.
 */
import { isIsoDate } from '../posting/dates';
import { priceUnitLabel } from './price-units';
import type { Unit } from '../units/units';

export const QUOTE_TABLE_NAME = 'Metal Quote Table';

export interface QuoteColumn {
  name: string;
  unit: Unit;
}

function quote(cell: string): string {
  return /[",\r\n;\t]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

/** The header of a reference's column: its name and unit. */
export function columnHeader(column: QuoteColumn): string {
  return `${column.name} (${priceUnitLabel(column.unit)})`;
}

/**
 * The file text. `rows` maps an ISO date to the cells of that date, one per column in order
 * (empty string = no price). Dates run oldest first, as in the Excel table.
 */
export function buildPriceFile(
  columns: QuoteColumn[],
  rows: ReadonlyMap<string, string[]>
): string {
  const lines = [['Date', ...columns.map(columnHeader)].map(quote).join(',')];
  for (const date of [...rows.keys()].sort()) {
    lines.push([date, ...(rows.get(date) ?? [])].map(quote).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export class PriceFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PriceFileError';
  }
}

export interface ParsedPriceFile {
  /** The column headers after `Date`, as written. */
  headers: string[];
  rows: { line: number; date: string; cells: string[] }[];
}

const DELIMITERS = [',', ';', '\t'] as const;

function detectDelimiter(firstLine: string): string {
  let best = ',';
  let bestCount = 0;
  for (const d of DELIMITERS) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** Split delimited text into records of cells, honouring double-quoted cells (RFC 4180). */
function splitRecords(text: string, delimiter: string): { line: number; cells: string[] }[] {
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  const endRecord = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== '')) records.push({ line: recordLine, cells });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new PriceFileError('The file has a quote that is never closed');
  if (cell !== '' || cells.length > 0) endRecord();
  return records;
}

/** A date written 2019-01-02 or 02/01/2019 (day first, as in the Excel table), as an ISO date; else null. */
export function parseFileDate(text: string): string | null {
  const t = text.trim();
  if (isIsoDate(t)) return t;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

/**
 * A price cell as a plain decimal text ("11,454.55" and "11 454.55" are read as 11454.55), or null
 * when it is not a number. Empty cells are not prices and are filtered before.
 */
export function parseFilePrice(text: string): string | null {
  const t = text.trim().replace(/\s/g, '');
  const grouped = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : t;
  return /^\d+(\.\d+)?$/.test(grouped) ? grouped : null;
}

/**
 * Read a price file: the first row is the header (`Date` first), every other row starts with a date
 * as written in the file (see `parseFileDate`). Throws PriceFileError when it is not a price file.
 */
export function parsePriceFile(input: string): ParsedPriceFile {
  const text = input.replace(/^\uFEFF/, '');
  if (text.trim() === '') throw new PriceFileError('The file is empty');
  const delimiter = detectDelimiter(text.split(/\r?\n/, 1)[0] ?? '');
  const [header, ...records] = splitRecords(text, delimiter);
  if (!header || (header.cells[0] ?? '').trim().toLowerCase() !== 'date') {
    throw new PriceFileError(
      'The first column must be headed Date, followed by one column per reference'
    );
  }
  const headers = header.cells.slice(1).map((h) => h.trim());
  if (headers.length === 0 || headers.every((h) => h === '')) {
    throw new PriceFileError('The file has no reference columns after Date');
  }
  return {
    headers,
    rows: records.map((r) => ({
      line: r.line,
      date: (r.cells[0] ?? '').trim(),
      cells: headers.map((_, i) => (r.cells[i + 1] ?? '').trim()),
    })),
  };
}

/** The reference name of a header: its text without a trailing unit such as ` (USD/t)`. */
export function headerName(header: string): { name: string; unit: string | null } {
  const m = /^(.*?)\s*\((USD\/(?:t|lb|kg))\)$/i.exec(header.trim());
  return m
    ? { name: (m[1] as string).trim(), unit: (m[2] as string).toLowerCase() }
    : { name: header.trim(), unit: null };
}
