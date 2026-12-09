import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  companyInput,
  stockValuationMethodOptions,
  type Company,
  type CompanyInput,
  type StockValuationMethod,
} from './companies.js';

export { companyInput, stockValuationMethodOptions };
export type { Company, CompanyInput, StockValuationMethod };

const columns = `id, name, legal_name AS "legalName", commercial_name AS "commercialName",
  country, vat_number AS "vatNumber", registration_number AS "registrationNumber",
  address_line_1 AS "addressLine1", address_line_2 AS "addressLine2", city, postal_code AS "postalCode",
  state_province AS "stateProvince", website, contact_person AS "contactPerson",
  contact_email AS "contactEmail", contact_phone AS "contactPhone",
  stock_valuation_method AS "stockValuationMethod", base_currency AS "baseCurrency",
  reporting_currency AS "reportingCurrency",
  address`;

export async function listCompanies(tenant: Tenant): Promise<Company[]> {
  return tenant.db.query<Company>(
    `SELECT ${columns} FROM companies WHERE organisation_id = $1 ORDER BY name`,
    [tenant.organisationId]
  );
}

/** The Companies page rows: the company and when it was created (the list is newest first). */
export async function listCompanyRows(
  tenant: Tenant
): Promise<(Company & { createdAt: string })[]> {
  return tenant.db.query<Company & { createdAt: string }>(
    `SELECT ${columns}, created_at AS "createdAt" FROM companies
      WHERE organisation_id = $1 ORDER BY name`,
    [tenant.organisationId]
  );
}

export async function getCompany(tenant: Tenant, id: string): Promise<Company | null> {
  return tenant.db.first<Company>(
    `SELECT ${columns} FROM companies WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

/** Create a company; extra statements (e.g. an attachment row) run in the same batch. */
export async function createCompany(
  tenant: Tenant,
  input: CompanyInput,
  extra: (id: string) => Statement[] = () => [],
  auditDetails?: Record<string, unknown>
): Promise<string> {
  const id = newId('co');
  await tenant.db.batch([
    sql(
      `INSERT INTO companies (
          id, organisation_id, name, legal_name, commercial_name, country,
          vat_number, registration_number, address_line_1, address_line_2,
          city, postal_code, state_province, website, contact_person,
          contact_email, contact_phone, stock_valuation_method, reporting_currency, address
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
      id,
      tenant.organisationId,
      input.name,
      input.legalName ?? null,
      input.commercialName ?? null,
      input.country,
      input.vatNumber ?? null,
      input.registrationNumber ?? null,
      input.addressLine1 ?? null,
      input.addressLine2 ?? null,
      input.city ?? null,
      input.postalCode ?? null,
      input.stateProvince ?? null,
      input.website ?? null,
      input.contactPerson ?? null,
      input.contactEmail ?? null,
      input.contactPhone ?? null,
      input.stockValuationMethod ?? null,
      input.reportingCurrency ?? null,
      input.address ?? null
    ),
    ...extra(id),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'company.created',
      objectType: 'company',
      objectId: id,
      details: auditDetails,
    }),
  ]);
  return id;
}

/** Returns false when the company does not exist in this organisation. */
export async function updateCompany(
  tenant: Tenant,
  id: string,
  input: CompanyInput
): Promise<boolean> {
  const update = sql(
    `UPDATE companies SET
        name = $1, legal_name = $2, commercial_name = $3, country = $4,
        vat_number = $5, registration_number = $6, address_line_1 = $7, address_line_2 = $8,
        city = $9, postal_code = $10, state_province = $11, website = $12,
        contact_person = $13, contact_email = $14, contact_phone = $15,
        stock_valuation_method = $16, address = $17,
        reporting_currency = CASE WHEN $18::text = base_currency THEN NULL ELSE $18::text END,
        updated_at = now_iso()
       WHERE organisation_id = $19 AND id = $20 RETURNING id`,
    input.name,
    input.legalName ?? null,
    input.commercialName ?? null,
    input.country,
    input.vatNumber ?? null,
    input.registrationNumber ?? null,
    input.addressLine1 ?? null,
    input.addressLine2 ?? null,
    input.city ?? null,
    input.postalCode ?? null,
    input.stateProvince ?? null,
    input.website ?? null,
    input.contactPerson ?? null,
    input.contactEmail ?? null,
    input.contactPhone ?? null,
    input.stockValuationMethod ?? null,
    input.address ?? null,
    input.reportingCurrency ?? null,
    tenant.organisationId,
    id
  );
  const rows = await tenant.db.query(update.text, update.params);
  if (rows.length === 0) return false;
  await tenant.db.batch([
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'company.updated',
      objectType: 'company',
      objectId: id,
    }),
  ]);
  return true;
}
