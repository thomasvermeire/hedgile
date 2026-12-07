import { sql, type Db, type Statement } from './client.js';
import { newId } from './ids.js';

export interface AuditEntry {
  organisationId: string;
  userId: string | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  details?: Record<string, unknown>;
}

/** The audit row as a statement, to put in the same `db.batch` as the write it records. */
export function auditStatement(entry: AuditEntry): Statement {
  return sql(
    `INSERT INTO audit_log (id, organisation_id, user_id, action, object_type, object_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    newId('aud'),
    entry.organisationId,
    entry.userId,
    entry.action,
    entry.objectType,
    entry.objectId ?? null,
    entry.details ? JSON.stringify(entry.details) : null
  );
}

export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  const s = auditStatement(entry);
  await db.execute(s.text, s.params);
}
