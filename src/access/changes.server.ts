import { parameterDefinitions, isParameterKey } from '../parameters/registry.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import { changeActions, changeKind, describeChange, type RecentChange } from './changes.js';

export * from './changes.js';

interface AuditRow {
  id: string;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string;
  userName: string | null;
  userEmail: string | null;
}

function parameterLabel(key: string): string {
  return isParameterKey(key) ? parameterDefinitions[key].label : key;
}

/**
 * Role, access and admin-setting changes of the tenant's organisation, newest first (`seq` is the
 * exact write order), with who made them, when, and the value before and after. A read of the
 * append-only `audit_log`: nothing here writes it, and the database refuses updates and deletes.
 * Admin only.
 */
export async function listRecentChanges(
  tenant: Tenant,
  options: { limit?: number } = {}
): Promise<RecentChange[]> {
  requireAdmin(tenant);
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000);
  const rows = await tenant.db.query<AuditRow>(
    `SELECT a.id, a.action, a.details, a.created_at AS "createdAt",
            u.name AS "userName", u.email AS "userEmail"
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.organisation_id = $1 AND a.action = ANY($2::text[])
     ORDER BY a.seq DESC
     LIMIT $3`,
    [tenant.organisationId, changeActions, limit]
  );
  return rows.map((row) => ({
    id: row.id,
    kind: changeKind(row.action),
    action: row.action,
    ...describeChange(row.action, row.details, parameterLabel),
    who: row.userName ?? row.userEmail,
    at: row.createdAt,
  }));
}
