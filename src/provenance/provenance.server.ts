import { z } from 'zod';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  provenanceEntry,
  provenanceInput,
  type ProvenanceEntryInput,
  type ProvenanceInput,
  type ProvenanceRecord,
  type ProvenanceResult,
} from './provenance.js';

/** The input added to the provenance of a value that came in through Claude (the trigger keeps its meaning). */
export const VIA_CLAUDE_INPUT = { name: 'Entered via', value: 'Claude' } as const;

/**
 * The statement that records where a value came from. Put it in the same
 * `db.batch([...])` as the write of the value itself. Throws a ZodError on a bad entry.
 */
export function provenanceStatement(tenant: Tenant, entry: ProvenanceEntryInput): Statement {
  const e = provenanceEntry.parse(entry);
  // Entered through the Claude connector: still the user's own name (user_id); the way in is one more input.
  const inputs = tenant.via ? [...(e.inputs ?? []), VIA_CLAUDE_INPUT] : e.inputs;
  return sql(
    `INSERT INTO value_provenance
       (id, organisation_id, object_type, object_id, field, value, trigger, mode, formula, inputs, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    newId('prv'),
    tenant.organisationId,
    e.objectType,
    e.objectId,
    e.field,
    e.value,
    e.trigger,
    e.mode,
    e.formula ?? null,
    inputs?.length ? JSON.stringify(inputs) : null,
    tenant.userId
  );
}

interface Row extends Omit<ProvenanceRecord, 'inputs'> {
  inputs: unknown;
}

function parseInputs(raw: unknown): ProvenanceInput[] | null {
  if (raw === null || raw === undefined) return null;
  try {
    const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const parsed = z.array(provenanceInput).safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The latest provenance of one field of one object, with older entries (newest first). */
export async function getProvenance(
  tenant: Tenant,
  objectType: string,
  objectId: string,
  field: string
): Promise<ProvenanceResult | null> {
  const rows = await tenant.db.query<Row>(
    `SELECT p.id, p.object_type AS "objectType", p.object_id AS "objectId", p.field, p.value,
            p.trigger, p.mode, p.formula, p.inputs, p.user_id AS "userId",
            u.name AS "userName", u.email AS "userEmail", p.created_at AS "createdAt"
       FROM value_provenance p LEFT JOIN users u ON u.id = p.user_id
      WHERE p.organisation_id = $1 AND p.object_type = $2 AND p.object_id = $3 AND p.field = $4
      ORDER BY p.seq DESC`,
    [tenant.organisationId, objectType, objectId, field]
  );
  const history = rows.map((r) => ({ ...r, inputs: parseInputs(r.inputs) }));
  const latest = history[0];
  return latest ? { latest, history: history.slice(1) } : null;
}
