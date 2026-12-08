import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  partnerInput,
  partnerNumberPrefix,
  type Partner,
  type PartnerInput,
  type PartnerRole,
} from './partners.js';

export { partnerInput };
export type { Partner, PartnerInput, PartnerRole };

const columns = `id, role, number, name, address_line_1 AS "addressLine1",
  address_line_2 AS "addressLine2", city, postal_code AS "postalCode", country,
  contact_person AS "contactPerson", contact_email AS "contactEmail",
  contact_phone AS "contactPhone", vat_number AS "vatNumber"`;

/**
 * The organisation's vendors or customers, by number. Contracts (and any other module) pick their
 * counterparty from this list and keep its stable `id`.
 */
export async function listPartners(
  tenant: Tenant,
  filter: { role?: PartnerRole } = {}
): Promise<Partner[]> {
  return tenant.db.query<Partner>(
    `SELECT ${columns} FROM business_partners
      WHERE organisation_id = $1 AND ($2::text IS NULL OR role = $2) ORDER BY number`,
    [tenant.organisationId, filter.role ?? null]
  );
}

export async function getPartner(tenant: Tenant, id: string): Promise<Partner | null> {
  return tenant.db.first<Partner>(
    `SELECT ${columns} FROM business_partners WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

/**
 * The partner a contract wants to pick, only if it exists in this organisation with that role
 * (a vendor cannot be the customer of a sales contract). Null otherwise.
 */
export async function pickPartner(
  tenant: Tenant,
  id: string,
  role: PartnerRole
): Promise<Partner | null> {
  const partner = await getPartner(tenant, id);
  return partner && partner.role === role ? partner : null;
}

/** Create a partner; its number (V000001, C000001, ...) is the next free one for its role. */
export async function createPartner(
  tenant: Tenant,
  role: PartnerRole,
  input: PartnerInput
): Promise<string> {
  const id = newId('bp');
  await tenant.db.batch([
    sql(
      `INSERT INTO business_partners (
         id, organisation_id, role, number, name, address_line_1, address_line_2, city,
         postal_code, country, contact_person, contact_email, contact_phone, vat_number)
       SELECT $1, $2, $3,
              $4 || lpad((COALESCE(MAX(substr(number, 2)::int), 0) + 1)::text, 6, '0'),
              $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
         FROM business_partners WHERE organisation_id = $2 AND role = $3`,
      id,
      tenant.organisationId,
      role,
      partnerNumberPrefix[role],
      input.name,
      input.addressLine1,
      input.addressLine2,
      input.city,
      input.postalCode,
      input.country,
      input.contactPerson,
      input.contactEmail,
      input.contactPhone,
      input.vatNumber
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: `${role}.created`,
      objectType: 'business_partner',
      objectId: id,
    }),
  ]);
  return id;
}

/** Update a partner's details (number and role never change); false when it is not this organisation's. */
export async function updatePartner(
  tenant: Tenant,
  id: string,
  input: PartnerInput
): Promise<boolean> {
  const existing = await getPartner(tenant, id);
  if (!existing) return false;
  await tenant.db.batch([
    sql(
      `UPDATE business_partners SET name = $1, address_line_1 = $2, address_line_2 = $3, city = $4,
              postal_code = $5, country = $6, contact_person = $7, contact_email = $8,
              contact_phone = $9, vat_number = $10, updated_at = now_iso()
        WHERE organisation_id = $11 AND id = $12`,
      input.name,
      input.addressLine1,
      input.addressLine2,
      input.city,
      input.postalCode,
      input.country,
      input.contactPerson,
      input.contactEmail,
      input.contactPhone,
      input.vatNumber,
      tenant.organisationId,
      id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: `${existing.role}.updated`,
      objectType: 'business_partner',
      objectId: id,
    }),
  ]);
  return true;
}
