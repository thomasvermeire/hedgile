import { sql, type Statement } from '../db/client.js';
import { auditStatement } from '../db/audit.js';
import { DEMO_ORGANISATION_ID, resetRules } from './reset-rules.js';
import { splitSql } from './sql.js';

export interface ResetActor {
  userId: string | null;
  email: string | null;
}

/**
 * Every statement of a reset, in order: the deletes from `resetRules`, the start data (the
 * statements of `db/reset-demo.sql`) and the `demo.reset` audit row. Run them in one atomic batch
 * or transaction. The seed script names the demo organisation, so only that one can be reset.
 */
export function buildResetStatements(
  organisationId: string,
  seedSql: string,
  actor: ResetActor,
  at: Date = new Date()
): Statement[] {
  if (organisationId !== DEMO_ORGANISATION_ID) {
    throw new Error(`Only the demo organisation (${DEMO_ORGANISATION_ID}) can be reset`);
  }
  const deletes = resetRules
    .filter((rule) => rule.action === 'reset')
    .map((rule) =>
      sql(
        `DELETE FROM ${rule.table} WHERE organisation_id = $1${
          rule.except ? ` AND NOT (${rule.except})` : ''
        }`,
        organisationId
      )
    );
  const seed = splitSql(seedSql).map((text) => sql(text));
  const record = auditStatement({
    organisationId,
    userId: actor.userId,
    action: 'demo.reset',
    objectType: 'organisation',
    objectId: organisationId,
    details: { by: actor.email, at: at.toISOString() },
  });
  return [...deletes, ...seed, record];
}
