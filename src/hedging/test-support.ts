/** Helpers shared by the hedging tests (not shipped: only tests import this). */
import type { Tenant } from '../tenancy/tenant';
import type { TestDb } from '../test/db';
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
 * Organisation Hedgile as seeded by the migrations (references, calendars with holidays), with its
 * placeholder prices replaced by the Metal Quote Table of the workbook (USD/kg), plus a user.
 */
export async function hedgileWithQuoteTable(db: TestDb): Promise<Tenant> {
  await db.exec(`
    INSERT INTO users (id, issuer, subject, email) VALUES ('u_hedge', 'https://id.laimon.test', 'u_hedge', 'hedge@x.test');
    DELETE FROM prices WHERE organisation_id = 'org_hedgile';
  `);
  const statements = [
    ...NICKEL_QUOTES.map(([date, value]) => ({ ref: NICKEL_REF, date, value })),
    ...COBALT_QUOTES.map(([date, value]) => ({ ref: COBALT_REF, date, value })),
  ];
  for (const { ref, date, value } of statements) {
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ($1, 'org_hedgile', $2, $3, $4, 'upload', $3)`,
      [`prc_${ref}_${date}`, ref, date, value]
    );
  }
  return tenantFor(db);
}
