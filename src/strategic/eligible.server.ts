/**
 * Which lots can go into the strategic inventory, and the company/metal checks around it. Business rules only
 * (no Hono, no React). Tenant-scoped: every query filters on the organisation.
 */
import { FieldInputError } from '../contracts/input-error.js';
import { getCompany } from '../master-data/companies.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { amount, div, mul, roundValue, toDecimalString } from '../units/decimal.js';
import type { EligibleLot } from './strategic.js';

export class StrategicInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'StrategicInputError';
  }
}

/**
 * Contracts carry no company; a lot belongs to the company of its storage location's plant. A lot (or a
 * contract quantity without a lot) with no storage location belongs to the organisation's only company.
 * Expects the alias `p` (plants, left-joined through the lot's storage location) and parameters `$1` (organisation) and the company one.
 */
export const companyScope = (companyParam: string): string =>
  `(p.company_id = ${companyParam} OR (p.id IS NULL
      AND (SELECT COUNT(*) FROM companies WHERE organisation_id = $1) = 1))`;

/** The organisation's company and the canonical name of its metal; refuses anything else. */
export async function requireCompanyAndMetal(
  tenant: Tenant,
  companyId: string,
  metal: string
): Promise<{ companyId: string; companyName: string; metal: string }> {
  const company = await getCompany(tenant, companyId);
  if (!company) throw new StrategicInputError('companyId', 'Choose a company of this organisation');
  const found = await tenant.db.first<{ name: string }>(
    'SELECT name FROM metals WHERE organisation_id = $1 AND lower(name) = lower($2)',
    [tenant.organisationId, metal]
  );
  if (!found) throw new StrategicInputError('metal', 'Choose a metal of this organisation');
  return { companyId: company.id, companyName: company.name, metal: found.name };
}

interface EligibleRow {
  lotId: string;
  lotNumber: string;
  contractId: string;
  contractNumber: string;
  deliveryDate: string;
  kg: string;
  val: string;
}

/**
 * The purchased lots of the company that hold the metal and are final in quantity (an active final analysis
 * stage FA) and in price (every active hedging line of the lot is KNOWN), and are not strategic yet for this
 * metal. Cheapest first: the weighted average price of the lot's lines, lowest to highest.
 */
export async function listEligibleLots(
  tenant: Tenant,
  companyId: string,
  metalName: string
): Promise<EligibleLot[]> {
  const { metal } = await requireCompanyAndMetal(tenant, companyId, metalName);
  const rows = await tenant.db.query<EligibleRow>(
    `SELECT l.id AS "lotId", l.number AS "lotNumber", c.id AS "contractId", c.number AS "contractNumber",
            l.delivery_date AS "deliveryDate", hl.kg::text AS kg, hl.val::text AS val
       FROM lots l
       JOIN contracts c ON c.id = l.contract_id AND c.organisation_id = l.organisation_id
                       AND c.direction = 'purchase'
       LEFT JOIN storage_locations sl ON sl.id = l.storage_location_id AND sl.organisation_id = l.organisation_id
       LEFT JOIN plants p ON p.id = sl.plant_id AND p.organisation_id = l.organisation_id
       JOIN (
         SELECT h.lot_id, SUM(h.quantity_kg) AS kg, SUM(h.quantity_kg * h.price) AS val,
                bool_and(h.price_status = 'KNOWN') AS known
           FROM metal_hedging_lines h
           JOIN pricing_lines pl ON pl.id = h.pricing_line_id AND pl.organisation_id = h.organisation_id
          WHERE h.organisation_id = $1 AND lower(pl.metal) = lower($3) AND pl.line_kind = 'physical'
            AND h.lot_id IS NOT NULL AND h.is_reversal = FALSE
            AND NOT EXISTS (SELECT 1 FROM metal_hedging_lines r
                             WHERE r.organisation_id = h.organisation_id AND r.reverses_line_id = h.id)
          GROUP BY h.lot_id
       ) hl ON hl.lot_id = l.id
      WHERE l.organisation_id = $1 AND hl.known AND hl.kg > 0 AND ${companyScope('$2')}
        AND EXISTS (SELECT 1 FROM analyses a JOIN quality_stages qs ON qs.id = a.stage_id
                     WHERE a.organisation_id = l.organisation_id AND a.lot_id = l.id
                       AND qs.code = 'FA' AND qs.status = 'active')
        AND NOT EXISTS (SELECT 1 FROM strategic_build_lots s
                         WHERE s.organisation_id = l.organisation_id AND s.lot_id = l.id
                           AND lower(s.metal) = lower($3))
      ORDER BY hl.val / hl.kg ASC, l.number ASC`,
    [tenant.organisationId, companyId, metal]
  );
  return rows.map((r) => {
    const kg = amount(r.kg);
    const value = amount(r.val);
    const unit = div(value, kg);
    return {
      lotId: r.lotId,
      lotNumber: r.lotNumber,
      contractId: r.contractId,
      contractNumber: r.contractNumber,
      deliveryDate: r.deliveryDate,
      metalKg: toDecimalString(kg, 5),
      unitPrice: toDecimalString(unit, 12),
      valueUsd: toDecimalString(roundValue(mul(kg, unit)), 2),
    };
  });
}
