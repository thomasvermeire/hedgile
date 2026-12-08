/** Helpers shared by the hedging tests (not shipped: only tests import this). */
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';
import { COBALT_QUOTES, NICKEL_QUOTES } from './fixtures/quote-table';

export const NICKEL_REF = 'ref_lme_ni_cash';
export const COBALT_REF = 'ref_mb_co_mbll';

export function tenantFor(db: TestDb, organisationId = 'org_hedgile', userId = 'u_hedge'): Tenant {
  return {
    db,
    organisationId,
    organisationName: organisationId,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role: 'admin',
  };
}

/**
 * Organisation Hedgile as in the demo (db/reset-demo.sql: materials, partners, references, calendars with
 * holidays), with its seed prices (up to 2018-12-31) replaced by the full Metal Quote Table of the workbook (USD/kg).
 */
export async function hedgileWithQuoteTable(db: TestDb): Promise<Tenant> {
  await seedOrgWithUser(db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u_hedge',
    email: 'hedge@x.test',
    role: 'admin',
  });
  await runSqlFile(db, 'db/reset-demo.sql');
  await loadQuoteTable(db);
  return tenantFor(db);
}

/** Replaces Hedgile's prices with the workbook's Metal Quote Table. */
export async function loadQuoteTable(db: TestDb): Promise<void> {
  await db.exec("DELETE FROM prices WHERE organisation_id = 'org_hedgile';");
  for (const [ref, quotes] of [
    [NICKEL_REF, NICKEL_QUOTES],
    [COBALT_REF, COBALT_QUOTES],
  ] as const) {
    for (const [date, value] of quotes) {
      await db.execute(
        `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
         VALUES ($1, 'org_hedgile', $2, $3, $4, 'upload', $3)`,
        [`prc_${ref}_${date}`, ref, date, value]
      );
    }
  }
}
