import type { Db, Statement } from '../db/client.js';
import type { Tenant } from '../tenancy/tenant.js';

const AUDIT_INSERT = /^\s*INSERT INTO audit_log\b/i;
/** Position of `details` among the placeholders of `auditStatement` (details is $7). */
const DETAILS_PARAM = 6;

function mark(text: string, params: readonly unknown[]): readonly unknown[] {
  if (!AUDIT_INSERT.test(text) || params.length <= DETAILS_PARAM) return params;
  const raw = params[DETAILS_PARAM];
  let details: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      // not JSON: keep the audit row as it is and only add the marker
    }
  }
  const next = [...params];
  next[DETAILS_PARAM] = JSON.stringify({ ...details, via: 'claude' });
  return next;
}

/**
 * A database that adds `via: 'claude'` to the details of every audit row written through it, so the
 * services behind the screens stay unchanged and everything Claude writes is told apart in the audit
 * trail. The user (`audit_log.user_id`) is still the signed-in person.
 */
export function viaClaudeDb(db: Db): Db {
  const statement = (s: Statement): Statement => ({ text: s.text, params: mark(s.text, s.params) });
  return {
    query: (text, params = []) => db.query(text, mark(text, params)),
    first: (text, params = []) => db.first(text, mark(text, params)),
    execute: (text, params = []) => db.execute(text, mark(text, params)),
    batch: (statements) => db.batch(statements.map(statement)),
  };
}

/** The tenant as the services see it for a Claude call: same user, organisation and role; audit and provenance say `via` Claude. */
export function viaClaude(tenant: Tenant): Tenant {
  return { ...tenant, db: viaClaudeDb(tenant.db), via: 'claude' };
}
