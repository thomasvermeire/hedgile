import { getCalendar } from '../calendars/calendars.server.js';
import { isoWeekday, type PublicationCalendar } from '../calendars/publication-days.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { listActiveReferences } from '../master-data/references.server.js';
import { today } from '../posting/dates.js';
import { getTestMode } from '../posting/test-mode.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  PriceFileError,
  QUOTE_TABLE_NAME,
  buildPriceFile,
  headerName,
  parseFileDate,
  parseFilePrice,
  parsePriceFile,
  type QuoteColumn,
} from './price-file.js';
import type { SkippedCell, UploadReport } from './types.js';
import { PRICE_PLACES, priceFromKg, priceToKg, priceUnitLabel } from './price-units.js';
import { getPriceReference, priceStatements, type PriceReference } from './prices.server.js';

export { PriceFileError } from './price-file.js';
export type { SkippedCell, UploadReport } from './types.js';

/** Largest file accepted, and the most prices one upload may add. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_NEW_PRICES = 5000;

interface Column {
  index: number;
  reference: PriceReference;
  calendar: PublicationCalendar | null;
  existing: Set<string>;
}

function isPublicationDate(calendar: PublicationCalendar | null, date: string): boolean {
  if (!calendar) return false;
  return calendar.weekdays.includes(isoWeekday(date)) && !calendar.holidays.includes(date);
}

/** The download: one file per reference, or every active reference in one file. Null: unknown reference. */
export async function buildDownload(
  tenant: Tenant,
  referenceId: string | null
): Promise<{ fileName: string; text: string } | null> {
  let references: PriceReference[];
  if (referenceId) {
    const one = await getPriceReference(tenant, referenceId);
    if (!one) return null;
    references = [one];
  } else {
    references = [];
    for (const r of await listActiveReferences(tenant)) {
      const full = await getPriceReference(tenant, r.id);
      if (full) references.push(full);
    }
  }
  const columns: QuoteColumn[] = references.map((r) => ({ name: r.name, unit: r.unit }));
  const rows = new Map<string, string[]>();
  for (const [i, reference] of references.entries()) {
    const prices = await tenant.db.query<{ date: string; kg: string }>(
      `SELECT price_date AS date, value::text AS kg FROM prices
       WHERE organisation_id = $1 AND metal_reference_id = $2 ORDER BY price_date`,
      [tenant.organisationId, reference.id]
    );
    for (const p of prices) {
      let cells = rows.get(p.date);
      if (!cells) {
        cells = references.map(() => '');
        rows.set(p.date, cells);
      }
      cells[i] = priceFromKg(p.kg, reference.unit);
    }
  }
  const fileName = `${QUOTE_TABLE_NAME}${referenceId && references[0] ? ` - ${references[0].name}` : ''}.csv`;
  return { fileName, text: buildPriceFile(columns, rows) };
}

async function resolveColumns(
  tenant: Tenant,
  headers: string[],
  only: PriceReference | null
): Promise<{ columns: Column[]; ignored: UploadReport['ignoredColumns'] }> {
  let candidates: PriceReference[];
  if (only) candidates = [only];
  else {
    candidates = [];
    for (const r of await listActiveReferences(tenant)) {
      const full = await getPriceReference(tenant, r.id);
      if (full) candidates.push(full);
    }
  }
  const everyReference = only ? await listActiveReferences(tenant) : candidates;
  const columns: Column[] = [];
  const ignored: UploadReport['ignoredColumns'] = [];
  for (const [index, header] of headers.entries()) {
    if (header === '') continue;
    const { name, unit } = headerName(header);
    const match = candidates.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (!match) {
      const other = everyReference.some((r) => r.name.toLowerCase() === name.toLowerCase());
      ignored.push({
        header,
        reason: other
          ? `Not the reference of this page (${only?.name ?? ''})`
          : 'No reference has this name',
      });
    } else if (columns.some((c) => c.reference.id === match.id)) {
      ignored.push({ header, reason: `Another column already holds ${match.name}` });
    } else if (unit !== null && unit !== priceUnitLabel(match.unit).toLowerCase()) {
      ignored.push({
        header,
        reason: `Unit ${unit.toUpperCase()} differs from the reference's ${priceUnitLabel(match.unit)}`,
      });
    } else {
      const existing = new Set(
        (
          await tenant.db.query<{ date: string }>(
            'SELECT price_date AS date FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2',
            [tenant.organisationId, match.id]
          )
        ).map((r) => r.date)
      );
      columns.push({
        index,
        reference: match,
        calendar: await getCalendar(tenant, match.id),
        existing,
      });
    }
  }
  return { columns, ignored };
}

/**
 * Upload a price file (the layout of `buildDownload`) for one reference or for every column of the file.
 * Each cell becomes a price unless it is refused: a date outside the reference's publication calendar,
 * a date in the future (outside test mode), a date that already has a price, a repeated date, or a cell
 * that is not a price. Refused cells are listed in the report, never silently dropped. The prices of
 * one upload are written together with their provenance, an audit row and the stored file.
 * Returns null when `referenceId` is not in this organisation; throws PriceFileError for a file that
 * cannot be read at all.
 */
export async function uploadPrices(
  tenant: Tenant,
  bucket: R2Bucket,
  input: {
    fileName: string;
    contentType: string;
    bytes: ArrayBuffer;
    referenceId?: string | null;
  },
  now: Date = new Date()
): Promise<UploadReport | null> {
  const only = input.referenceId ? await getPriceReference(tenant, input.referenceId) : null;
  if (input.referenceId && !only) return null;
  if (input.bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new PriceFileError(`The file is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB`);
  }
  const fileName = input.fileName.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 200) || 'prices.csv';
  const parsed = parsePriceFile(new TextDecoder('utf-8').decode(input.bytes));
  const { columns, ignored } = await resolveColumns(tenant, parsed.headers, only);
  if (columns.length === 0) {
    throw new PriceFileError(
      only
        ? `The file has no column for ${only.name}. Headers are matched on the reference name, e.g. ${only.name} (${priceUnitLabel(only.unit)})`
        : 'No column of the file matches a reference. Headers are matched on the reference name, e.g. LME Nickel Cash Settlement (USD/t)'
    );
  }

  const testMode = await getTestMode(tenant);
  const todayDate = today(now);
  const skipped: SkippedCell[] = [];
  const accepted: { column: Column; date: string; value: string; line: number }[] = [];
  const seen = new Set<string>();

  for (const row of parsed.rows) {
    const filled = columns.filter((c) => row.cells[c.index] !== '');
    if (filled.length === 0) continue;
    const date = parseFileDate(row.date);
    if (!date) {
      skipped.push({ reference: '', date: row.date, line: row.line, reason: 'Not a valid date' });
      continue;
    }
    for (const column of filled) {
      const cell = row.cells[column.index] as string;
      const name = column.reference.name;
      const skip = (reason: string) =>
        skipped.push({ reference: name, date: row.date, line: row.line, reason });
      const value = parseFilePrice(cell);
      if (!testMode && date > todayDate) skip('In the future');
      else if (!isPublicationDate(column.calendar, date)) skip('Outside the publication calendar');
      else if (value === null || !/[1-9]/.test(value)) skip(`Not a valid price: ${cell}`);
      else if ((value.split('.')[1] ?? '').length > PRICE_PLACES[column.reference.unit]) {
        skip(`More than ${PRICE_PLACES[column.reference.unit]} decimals: ${cell}`);
      } else if (column.existing.has(date)) skip('Already has a price');
      else if (seen.has(`${column.reference.id}|${date}`)) skip('Date repeated in the file');
      else {
        seen.add(`${column.reference.id}|${date}`);
        accepted.push({ column, date, value, line: row.line });
      }
    }
  }

  const report: UploadReport = {
    fileName,
    attachmentId: null,
    added: accepted.length,
    addedByReference: columns
      .map((c) => ({
        referenceId: c.reference.id,
        name: c.reference.name,
        count: accepted.filter((a) => a.column === c).length,
      }))
      .filter((c) => c.count > 0),
    skipped,
    ignoredColumns: ignored,
  };
  if (accepted.length === 0) return report;
  if (accepted.length > MAX_NEW_PRICES) {
    throw new PriceFileError(
      `The file would add ${accepted.length} prices; at most ${MAX_NEW_PRICES} per upload. Split it in parts.`
    );
  }

  const uploadId = newId('upl');
  const attachmentId = newId('att');
  const key = `${tenant.organisationId}/price-uploads/${uploadId}/${fileName}`;
  const contentType = input.contentType || 'text/csv';
  await bucket.put(key, input.bytes, { httpMetadata: { contentType } });

  const statements: Statement[] = [
    sql(
      `INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
       VALUES ($1, $2, 'price_upload', $3, $4, $5, $6, $7, $8)`,
      attachmentId,
      tenant.organisationId,
      uploadId,
      key,
      fileName,
      contentType,
      input.bytes.byteLength,
      tenant.userId
    ),
  ];
  for (const a of accepted) {
    statements.push(
      ...priceStatements(tenant, {
        referenceId: a.column.reference.id,
        date: a.date,
        valueKg: priceToKg(a.value, a.column.reference.unit),
        value: a.value,
        unit: a.column.reference.unit,
        postingDate: todayDate,
        sourceType: 'upload',
        fileName,
        attachmentId,
        origin: `line ${a.line}`,
      }).statements
    );
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'prices.uploaded',
      objectType: 'price_upload',
      objectId: uploadId,
      details: {
        fileName,
        added: accepted.length,
        skipped: skipped.length,
        references: report.addedByReference.map((r) => [r.referenceId, r.count]),
      },
    })
  );
  try {
    await tenant.db.batch(statements);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  report.attachmentId = attachmentId;
  return report;
}
