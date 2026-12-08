import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import { createLogger } from '../utils/logger.js';
import { buildResetStatements, type ResetActor } from './reset-plan.js';
import { DEMO_ORGANISATION_ID } from './reset-rules.js';
import { demoSeedSql } from './seed.js';

export class NotDemoOrganisationError extends Error {
  constructor() {
    super('Only the demo organisation can be reset');
    this.name = 'NotDemoOrganisationError';
  }
}

export interface ResetResult {
  /** Files deleted from storage. */
  removedFiles: number;
}

/**
 * Puts the demo organisation back to its start state (master data and settings as seeded, prices
 * up to 31/12/2018, no transactions, no drafts, test mode off), in one atomic batch with the
 * `demo.reset` audit row. Admin only. Files of removed attachments and drafts are deleted from
 * storage once the batch has committed. Users, members and the audit trail are kept.
 */
export async function resetDemoData(
  tenant: Tenant,
  actor: ResetActor,
  bucket: R2Bucket,
  seedSql: string = demoSeedSql
): Promise<ResetResult> {
  requireAdmin(tenant);
  if (tenant.organisationId !== DEMO_ORGANISATION_ID) throw new NotDemoOrganisationError();

  const files = await tenant.db.query<{ key: string }>(
    `SELECT r2_key AS key FROM attachments WHERE organisation_id = $1
     UNION SELECT r2_key FROM extraction_drafts WHERE organisation_id = $1`,
    [tenant.organisationId]
  );
  await tenant.db.batch(buildResetStatements(tenant.organisationId, seedSql, actor));

  const log = createLogger('info');
  let removedFiles = 0;
  for (const { key } of files) {
    try {
      await bucket.delete(key);
      removedFiles++;
    } catch (error) {
      log.error('demo reset: could not delete a stored file', {
        key,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { removedFiles };
}
