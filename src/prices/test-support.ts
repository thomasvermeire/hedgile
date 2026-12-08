/** Helpers shared by the price tests (not shipped: only tests import this). */
import type { Tenant } from '../tenancy/tenant';
import type { TestDb } from '../test/db';

export function tenantOf(
  db: TestDb,
  organisationId: string,
  userId: string,
  role: Tenant['role'] = 'admin'
): Tenant {
  return {
    db,
    organisationId,
    organisationName: organisationId,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role,
  };
}

/**
 * One nickel reference for an organisation (USD/t, Monday to Friday, New Year's Day 2019 a holiday), no
 * prices. Returns the reference id. The organisation must exist (see `seedOrgWithUser`).
 */
export async function seedNickelReference(db: TestDb, orgId: string): Promise<string> {
  const id = `ref_ni_${orgId}`;
  await db.exec(`
    INSERT INTO metals (id, organisation_id, symbol, name) VALUES ('mtl_ni_${orgId}', '${orgId}', 'Ni', 'Nickel');
    INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, price_unit)
      VALUES ('${id}', '${orgId}', 'Nickel', 'mtl_ni_${orgId}', 'LME Nickel', 'LME', 'upload', 'mt');
    INSERT INTO publication_calendars (id, organisation_id, metal_reference_id, weekdays)
      VALUES ('cal_ni_${orgId}', '${orgId}', '${id}', '1,2,3,4,5');
    INSERT INTO publication_holidays (id, organisation_id, calendar_id, date, name)
      VALUES ('hol_ni_${orgId}', '${orgId}', 'cal_ni_${orgId}', '2019-01-01', 'New Year''s Day');
  `);
  return id;
}
