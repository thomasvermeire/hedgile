import type { SourceType } from '../markets/markets.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Unit } from '../units/units.js';
import { priceFromKg, priceUnitLabel } from './price-units.js';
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
 * point for the hedging engine. `isoDate` is YYYY-MM-DD.
 */
export async function priceOn(
  tenant: Tenant,
  referenceId: string,
  isoDate: string
): Promise<PriceOn | null> {
  const row = await tenant.db.first<{ date: string; value: string }>(
    `SELECT price_date AS date, value::text AS value FROM prices
     WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date <= $3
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

interface PriceDbRow {
  id: string;
  date: string;
  valueKg: string;
  sourceType: SourceType;
  postingDate: string;
  systemDate: string;
}

/** Every price of a reference, newest date first. */
export async function listPrices(
  tenant: Tenant,
  referenceId: string,
  unit: Unit
): Promise<PriceRow[]> {
  const rows = await tenant.db.query<PriceDbRow>(
    `SELECT id, price_date AS date, value::text AS "valueKg", source_type AS "sourceType",
            posting_date AS "postingDate", system_date AS "systemDate"
       FROM prices WHERE organisation_id = $1 AND metal_reference_id = $2
      ORDER BY price_date DESC`,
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
export async function getPricePage(tenant: Tenant, referenceId: string): Promise<PricePage | null> {
  const reference = await getPriceReference(tenant, referenceId);
  if (!reference) return null;
  const [prices, source] = await Promise.all([
    listPrices(tenant, referenceId, reference.unit),
    latestUpdate(tenant, referenceId),
  ]);
  return { reference, unitLabel: priceUnitLabel(reference.unit), source, prices };
}
