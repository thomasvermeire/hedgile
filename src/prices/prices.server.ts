import { getCalendar } from '../calendars/calendars.server.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { SourceType } from '../markets/markets.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { isIsoDate, postingDateSchema, today } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { snapshotAfterPrices } from '../snapshots/snapshots.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Unit } from '../units/units.js';
import { publicationDays } from '../calendars/publication-days.js';
import { monthlyAverages } from './averages.js';
import { assessNewPrice, type NewPriceReview } from './outliers.server.js';
import { nextPublicationDay } from './next-date.js';
import {
  priceEntryInput,
  priceFromKg,
  priceToKg,
  priceUnitLabel,
  priceValueSchema,
} from './price-units.js';
import type { PricePage, PriceRow, PriceSource } from './types.js';

export type { PricePage, PriceRow, PriceSource } from './types.js';

/** A metal reference as the price pages need it (unit included). */
export interface PriceReference {
  id: string;
  metal: string;
  name: string;
  source: string;
  unit: Unit;
}

export async function getPriceReference(
  tenant: Tenant,
  referenceId: string
): Promise<PriceReference | null> {
  return tenant.db.first<PriceReference>(
    `SELECT id, metal, name, source, price_unit AS unit FROM metal_references
     WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, referenceId]
  );
}

export interface PriceOn {
  /** USD per kg, exact (the stored base). */
  value: string;
  /** KNOWN: published for that date. LAST_KNOWN: the latest earlier price stands in for it. */
  status: 'KNOWN' | 'LAST_KNOWN';
  /** The date the price was published for (the asked date when KNOWN). */
  date: string;
}

/**
 * The price of a reference on a date: the one published that day (KNOWN), else the latest
 * earlier one (LAST_KNOWN), else null. Tenant-scoped and read at the moment of use; the entry
 * point for the hedging engine. `isoDate` is YYYY-MM-DD. A price flagged as an outlier does not
 * count until it is accepted or corrected.
 */
export async function priceOn(
  tenant: Tenant,
  referenceId: string,
  isoDate: string
): Promise<PriceOn | null> {
  const row = await tenant.db.first<{ date: string; value: string }>(
    `SELECT price_date AS date, value::text AS value FROM prices
     WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date <= $3
       AND review_status <> 'flagged'
     ORDER BY price_date DESC LIMIT 1`,
    [tenant.organisationId, referenceId, isoDate]
  );
  if (!row) return null;
  return {
    value: row.value,
    status: row.date === isoDate ? 'KNOWN' : 'LAST_KNOWN',
    date: row.date,
  };
}

/**
 * `priceOn` for many dates of one reference in ONE query (each database call is a subrequest of the
 * Worker, which has a limit per request): the prices from the latest one on or before the earliest
 * date up to the latest date, then the same rule per date. Returns one result per date, in order.
 */
export async function pricesOn(
  tenant: Tenant,
  referenceId: string,
  isoDates: readonly string[]
): Promise<Array<PriceOn | null>> {
  if (isoDates.length === 0) return [];
  const sorted = [...isoDates].sort();
  const from = sorted[0] as string;
  const to = sorted[sorted.length - 1] as string;
  const rows = await tenant.db.query<{ date: string; value: string }>(
    `SELECT price_date AS date, value::text AS value FROM prices
     WHERE organisation_id = $1 AND metal_reference_id = $2 AND review_status <> 'flagged'
       AND price_date <= $4
       AND price_date >= COALESCE(
         (SELECT max(price_date) FROM prices
           WHERE organisation_id = $1 AND metal_reference_id = $2 AND review_status <> 'flagged'
             AND price_date <= $3),
         $3)
     ORDER BY price_date`,
    [tenant.organisationId, referenceId, from, to]
  );
  return isoDates.map((isoDate) => {
    let row: { date: string; value: string } | undefined;
    for (const r of rows) {
      if (r.date > isoDate) break;
      row = r;
    }
    if (!row) return null;
    return {
      value: row.value,
      status: row.date === isoDate ? 'KNOWN' : 'LAST_KNOWN',
      date: row.date,
    };
  });
}

interface PriceDbRow {
  id: string;
  date: string;
  valueKg: string;
  sourceType: SourceType;
  postingDate: string;
  systemDate: string;
  reviewStatus: 'none' | 'flagged' | 'accepted' | 'corrected';
  reviewPreviousDate: string | null;
  reviewPreviousKg: string | null;
  reviewDeviationPct: string | null;
  reviewThresholdPct: string | null;
  reviewExplanation: string | null;
  reviewExplanationSource: 'rules' | 'laimon' | null;
  enteredBy: string | null;
  originalKg: string | null;
  adjustedBy: string | null;
  adjustedAt: string | null;
}

/** Every price of a reference, newest date first. */
export async function listPrices(
  tenant: Tenant,
  referenceId: string,
  unit: Unit
): Promise<PriceRow[]> {
  const rows = await tenant.db.query<PriceDbRow>(
    `SELECT p.id, p.price_date AS date, p.value::text AS "valueKg", p.source_type AS "sourceType",
            p.posting_date AS "postingDate", p.system_date AS "systemDate",
            p.review_status AS "reviewStatus", p.review_previous_date AS "reviewPreviousDate",
            p.review_previous_value::text AS "reviewPreviousKg",
            p.review_deviation_pct AS "reviewDeviationPct",
            p.review_threshold_pct AS "reviewThresholdPct",
            p.review_explanation AS "reviewExplanation",
            p.review_explanation_source AS "reviewExplanationSource",
            COALESCE(cu.name, cu.email) AS "enteredBy", p.original_value::text AS "originalKg",
            COALESCE(au.name, au.email) AS "adjustedBy", p.adjusted_at AS "adjustedAt"
       FROM prices p
       LEFT JOIN users cu ON cu.id = p.created_by
       LEFT JOIN users au ON au.id = p.adjusted_by
      WHERE p.organisation_id = $1 AND p.metal_reference_id = $2
      ORDER BY p.price_date DESC`,
    [tenant.organisationId, referenceId]
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    value: priceFromKg(r.valueKg, unit),
    valueKg: r.valueKg,
    sourceType: r.sourceType,
    postingDate: r.postingDate,
    systemDate: r.systemDate,
    review:
      r.reviewStatus === 'none'
        ? null
        : {
            status: r.reviewStatus,
            previousDate: r.reviewPreviousDate,
            previousValue:
              r.reviewPreviousKg === null ? null : priceFromKg(r.reviewPreviousKg, unit),
            deviationPct: r.reviewDeviationPct,
            thresholdPct: r.reviewThresholdPct,
            explanation: r.reviewExplanation,
            explanationSource: r.reviewExplanationSource,
          },
    enteredBy: r.sourceType === 'manual' ? r.enteredBy : null,
    adjustment:
      r.originalKg !== null && r.adjustedBy !== null && r.adjustedAt !== null
        ? {
            originalValue: priceFromKg(r.originalKg, unit),
            by: r.adjustedBy,
            at: r.adjustedAt,
          }
        : null,
  }));
}

/** Source and time of the latest update (the most recently written price). */
export async function latestUpdate(
  tenant: Tenant,
  referenceId: string
): Promise<PriceSource | null> {
  const row = await tenant.db.first<{
    type: SourceType;
    fileName: string | null;
    attachmentId: string | null;
    updatedAt: string;
  }>(
    `SELECT source_type AS type, file_name AS "fileName", attachment_id AS "attachmentId",
            system_date AS "updatedAt"
       FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2
      ORDER BY seq DESC LIMIT 1`,
    [tenant.organisationId, referenceId]
  );
  return row;
}

/** What the Market Data > Metals > reference page shows; null when the reference is not the tenant's. */
export async function getPricePage(
  tenant: Tenant,
  referenceId: string,
  now: Date = new Date()
): Promise<PricePage | null> {
  const reference = await getPriceReference(tenant, referenceId);
  if (!reference) return null;
  const [prices, source] = await Promise.all([
    listPrices(tenant, referenceId, reference.unit),
    latestUpdate(tenant, referenceId),
  ]);
  const entry = await entryProposal(tenant, referenceId, now);
  const averages = monthlyAverages(prices, reference.unit);
  return { reference, unitLabel: priceUnitLabel(reference.unit), source, prices, averages, entry };
}

/** The entry row's proposal: the next open date of the calendar after the latest price. */
async function entryProposal(
  tenant: Tenant,
  referenceId: string,
  now: Date
): Promise<PricePage['entry']> {
  return {
    nextDate: await nextOpenDate(tenant, referenceId, now),
    today: today(now),
    testMode: await getTestMode(tenant),
  };
}

/**
 * The next date the reference's calendar publishes on after its latest price (or after yesterday
 * when it has no price yet): what the entry row proposes. Null when the reference has no calendar
 * or the calendar publishes on no day.
 */
export async function nextOpenDate(
  tenant: Tenant,
  referenceId: string,
  now: Date = new Date()
): Promise<string | null> {
  const calendar = await getCalendar(tenant, referenceId);
  if (!calendar) return null;
  const latest = await tenant.db.first<{ date: string | null }>(
    `SELECT MAX(price_date) AS date FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2`,
    [tenant.organisationId, referenceId]
  );
  const after =
    latest?.date ??
    new Date(Date.parse(`${today(now)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return nextPublicationDay(calendar, after);
}

/** A price entry that cannot be stored; `field` is the form field to show the message on. */
export class PriceEntryError extends Error {
  constructor(
    readonly field: string,
    message: string
  ) {
    super(message);
    this.name = 'PriceEntryError';
  }
}

export const FUTURE_PRICE_MESSAGE =
  'The price date cannot be in the future unless the organisation is in test mode';

export interface NewPrice {
  referenceId: string;
  date: string;
  /** The USD per kg to store. */
  valueKg: string;
  /** The price as given, in the reference's unit. */
  value: string;
  unit: Unit;
  postingDate: string;
  sourceType: SourceType;
  fileName?: string | null;
  attachmentId?: string | null;
  /** Where in the file the price was read, for provenance (e.g. `line 12`). */
  origin?: string;
  /** Set when the outlier rule flagged the price: it is stored flagged and audited as `price.flagged`. */
  review?: NewPriceReview | null;
}

/** The statements that store one price and its provenance: put them in one `db.batch`. */
export function priceStatements(
  tenant: Tenant,
  price: NewPrice
): { id: string; statements: Statement[] } {
  const id = newId('prc');
  const manual = price.sourceType === 'manual';
  const shown = `${price.value} ${priceUnitLabel(price.unit)}`;
  const review = price.review ?? null;
  return {
    id,
    statements: [
      sql(
        `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type,
                             file_name, attachment_id, posting_date, created_by,
                             review_status, review_previous_date, review_previous_value,
                             review_deviation_pct, review_threshold_pct, review_explanation,
                             review_explanation_source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
        id,
        tenant.organisationId,
        price.referenceId,
        price.date,
        price.valueKg,
        price.sourceType,
        price.fileName ?? null,
        price.attachmentId ?? null,
        price.postingDate,
        tenant.userId,
        review ? 'flagged' : 'none',
        review?.previousDate ?? null,
        review?.previousKg ?? null,
        review?.deviationPct ?? null,
        review ? String(review.thresholdPct) : null,
        review?.explanation ?? null,
        review ? 'rules' : null
      ),
      provenanceStatement(
        tenant,
        manual
          ? {
              objectType: 'price',
              objectId: id,
              field: 'value',
              value: shown,
              trigger: 'manual',
              mode: 'manual',
            }
          : {
              objectType: 'price',
              objectId: id,
              field: 'value',
              value: shown,
              trigger: 'market',
              mode: 'manual',
              formula: 'uploaded price',
              inputs: [
                {
                  name: 'uploaded price',
                  value: price.value,
                  source: [price.fileName, price.origin].filter(Boolean).join(', ') || undefined,
                },
              ],
            }
      ),
      ...(review
        ? [
            auditStatement({
              organisationId: tenant.organisationId,
              userId: tenant.userId,
              action: 'price.flagged',
              objectType: 'price',
              objectId: id,
              details: {
                referenceId: price.referenceId,
                date: price.date,
                value: price.value,
                unit: price.unit,
                previousDate: review.previousDate,
                deviationPct: review.deviationPct,
                thresholdPct: review.thresholdPct,
              },
            }),
          ]
        : []),
    ],
  };
}

/** Whether the calendar of the reference publishes on `date` (its weekdays minus its holidays). */
export async function isPublicationDay(
  tenant: Tenant,
  referenceId: string,
  date: string
): Promise<boolean> {
  const calendar = await getCalendar(tenant, referenceId);
  if (!calendar) return false;
  return publicationDays(calendar, date, date).length === 1;
}

/**
 * Type in one price (the entry row). `raw` is `{ date, value, postingDate? }`, the value in the
 * reference's unit. The date must be a publishing day of the reference's calendar with no price yet,
 * and not in the future outside test mode; the posting date defaults to today (past allowed, future
 * only in test mode). The price, its provenance (manual) and an audit row are written together.
 * Returns the new price id, or null when the reference is not in this organisation; throws
 * PriceEntryError for a field that cannot be accepted.
 */
export async function addManualPrice(
  tenant: Tenant,
  referenceId: string,
  raw: unknown,
  now: Date = new Date()
): Promise<string | null> {
  const reference = await getPriceReference(tenant, referenceId);
  if (!reference) return null;
  const input = priceEntryInput.safeParse(raw);
  if (!input.success) {
    const issue = input.error.issues[0];
    throw new PriceEntryError(String(issue?.path[0] ?? 'form'), issue?.message ?? 'Invalid');
  }
  const testMode = await getTestMode(tenant);
  const todayDate = today(now);

  const value = priceValueSchema(reference.unit).safeParse(input.data.value);
  if (!value.success)
    throw new PriceEntryError('value', value.error.issues[0]?.message ?? 'Invalid');
  const posting = postingDateSchema({ testMode, today: todayDate }).safeParse(
    input.data.postingDate
  );
  if (!posting.success) {
    throw new PriceEntryError('postingDate', posting.error.issues[0]?.message ?? 'Invalid');
  }

  const date = input.data.date;
  if (!isIsoDate(date)) throw new PriceEntryError('date', 'Enter a valid date (YYYY-MM-DD)');
  if (!testMode && date > todayDate) throw new PriceEntryError('date', FUTURE_PRICE_MESSAGE);
  if (!(await isPublicationDay(tenant, referenceId, date))) {
    throw new PriceEntryError('date', `${reference.name} does not publish on ${date}`);
  }
  const existing = await tenant.db.first(
    'SELECT 1 FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date = $3',
    [tenant.organisationId, referenceId, date]
  );
  if (existing) throw new PriceEntryError('date', `There is already a price for ${date}`);

  const valueKg = priceToKg(value.data, reference.unit);
  const review = await assessNewPrice(tenant, {
    referenceId,
    referenceName: reference.name,
    unit: reference.unit,
    date,
    valueKg,
    value: value.data,
  });
  const { id, statements } = priceStatements(tenant, {
    referenceId,
    date,
    valueKg,
    value: value.data,
    unit: reference.unit,
    postingDate: posting.data,
    sourceType: 'manual',
    review,
  });
  await tenant.db.batch([
    ...statements,
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'price.entered',
      objectType: 'price',
      objectId: id,
      details: {
        referenceId,
        date,
        value: value.data,
        unit: reference.unit,
        flagged: review !== null,
      },
    }),
  ]);
  // a flagged price is out of valuation until it is accepted or corrected: nothing to re-value yet
  if (!review) await snapshotAfterPrices(tenant, [referenceId], date, id);
  return id;
}
