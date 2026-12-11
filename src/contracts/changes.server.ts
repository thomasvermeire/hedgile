import type { Tenant } from '../tenancy/tenant.js';
import { HEDGING_CHANGE_ACTION, type ContractChange } from './changes.js';

interface Row {
  id: string;
  details: Record<string, unknown> | null;
  createdAt: string;
  userName: string | null;
  userEmail: string | null;
}

/**
 * The hedging changes of one contract, newest first (`seq` is the exact write order): a read of the
 * append-only `audit_log`, nothing here writes it. Empty for a contract of another organisation.
 */
export async function listContractChanges(
  tenant: Tenant,
  contractId: string
): Promise<ContractChange[]> {
  const rows = await tenant.db.query<Row>(
    `SELECT a.id, a.details, a.created_at AS "createdAt", u.name AS "userName", u.email AS "userEmail"
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.organisation_id = $1 AND a.object_type = 'contract' AND a.object_id = $2
        AND a.action = $3
      ORDER BY a.seq DESC`,
    [tenant.organisationId, contractId, HEDGING_CHANGE_ACTION]
  );
  return rows.map((row) => {
    const d = (row.details ?? {}) as Partial<ContractChange> & Record<string, unknown>;
    const empty = { start: null, end: null, estimated: false };
    return {
      id: row.id,
      at: row.createdAt,
      who: row.userName ?? row.userEmail,
      metal: String(d.metal ?? ''),
      kind: d.kind === 'provisional' ? 'provisional' : 'final',
      oldQp: { ...empty, ...(d.oldQp ?? {}) },
      newQp: { ...empty, ...(d.newQp ?? {}) },
      linesKept: Number(d.linesKept ?? 0),
      linesRemoved: Number(d.linesRemoved ?? 0),
      linesAdded: Number(d.linesAdded ?? 0),
      quantityBefore: d.quantityBefore ?? {},
      quantityAfter: d.quantityAfter ?? {},
      onHedgingReport: d.onHedgingReport === true,
      reportedBecause: String(d.reportedBecause ?? ''),
    };
  });
}
