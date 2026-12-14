import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import {
  parameterDefinitions,
  parameterKeys,
  type ParameterChange,
  type ParameterKey,
  type ParameterValue,
} from './registry.js';

export type { ParameterChange };

export const PARAMETER_CHANGED = 'parameter.changed';

export class InvalidParameterError extends Error {
  constructor(
    public readonly key: ParameterKey,
    message: string
  ) {
    super(message);
    this.name = 'InvalidParameterError';
  }
}

/**
 * The current value, read from the database at every call (never cached), or the
 * registry default when the organisation has no stored value.
 */
export async function getParameter<K extends ParameterKey>(
  tenant: Tenant,
  key: K
): Promise<ParameterValue<K>> {
  const def = parameterDefinitions[key];
  const row = await tenant.db.first<{ value: string }>(
    'SELECT value FROM organisation_parameters WHERE organisation_id = $1 AND key = $2',
    [tenant.organisationId, key]
  );
  if (!row) return def.default as ParameterValue<K>;
  const parsed = def.schema.safeParse(row.value);
  if (!parsed.success) throw new Error(`Stored value of parameter ${key} is invalid`);
  return parsed.data as ParameterValue<K>;
}

/**
 * Several current values in ONE database call (same rules as `getParameter`: never cached, the registry
 * default when nothing is stored). For pages on the subrequest budget that need more than one parameter.
 */
export async function getParameters<K extends ParameterKey>(
  tenant: Tenant,
  keys: readonly K[]
): Promise<{ [P in K]: ParameterValue<P> }> {
  if (keys.length === 0) return {} as { [P in K]: ParameterValue<P> };
  const placeholders = keys.map((_, i) => `$${i + 2}`).join(', ');
  const rows = await tenant.db.query<{ key: string; value: string }>(
    `SELECT key, value FROM organisation_parameters WHERE organisation_id = $1 AND key IN (${placeholders})`,
    [tenant.organisationId, ...keys]
  );
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const out = {} as { [P in K]: ParameterValue<P> };
  for (const key of keys) {
    const def = parameterDefinitions[key];
    const raw = stored.get(key);
    if (raw === undefined) {
      out[key] = def.default as ParameterValue<K>;
      continue;
    }
    const parsed = def.schema.safeParse(raw);
    if (!parsed.success) throw new Error(`Stored value of parameter ${key} is invalid`);
    out[key] = parsed.data as ParameterValue<K>;
  }
  return out;
}

function writeStatements(
  tenant: Tenant,
  key: ParameterKey,
  newValue: unknown,
  oldValue: unknown
): Statement[] {
  return [
    sql(
      `INSERT INTO organisation_parameters (organisation_id, key, value, updated_at, updated_by)
       VALUES ($1, $2, $3, now_iso(), $4)
       ON CONFLICT (organisation_id, key) DO UPDATE SET
         value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      tenant.organisationId,
      key,
      String(newValue),
      tenant.userId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: PARAMETER_CHANGED,
      objectType: 'parameter',
      objectId: key,
      details: { key, oldValue, newValue },
    }),
  ];
}

/**
 * Admin only. Validates, upserts and writes the audit entry
 * `{ key, oldValue, newValue }` in the same batch. Returns the stored value.
 */
export async function setParameter<K extends ParameterKey>(
  tenant: Tenant,
  key: K,
  value: unknown
): Promise<ParameterValue<K>> {
  requireAdmin(tenant);
  const parsed = parameterDefinitions[key].schema.safeParse(value);
  if (!parsed.success) {
    throw new InvalidParameterError(key, parsed.error.issues[0]?.message ?? 'Invalid value');
  }
  const newValue = parsed.data as ParameterValue<K>;
  const oldValue = await getParameter(tenant, key);
  await tenant.db.batch(writeStatements(tenant, key, newValue, oldValue));
  return newValue;
}

/** Thrown by `setParameters` when some values are invalid: one message per key, nothing written. */
export class InvalidParametersError extends Error {
  constructor(public readonly issues: Record<string, string>) {
    super('Some parameter values are invalid');
    this.name = 'InvalidParametersError';
  }
}

/**
 * Admin only. Several parameters in one atomic batch: every value is checked by its registry
 * schema first, and if any is invalid nothing is written (`InvalidParametersError`, one message per
 * key). Each parameter gets its own `parameter.changed` audit entry.
 */
export async function setParameters(
  tenant: Tenant,
  values: Partial<Record<ParameterKey, unknown>>
): Promise<ParameterKey[]> {
  requireAdmin(tenant);
  const issues: Record<string, string> = {};
  const parsedValues: [ParameterKey, unknown][] = [];
  for (const key of parameterKeys) {
    if (!(key in values)) continue;
    const parsed = parameterDefinitions[key].schema.safeParse(values[key]);
    if (parsed.success) parsedValues.push([key, parsed.data]);
    else issues[key] = parsed.error.issues[0]?.message ?? 'Invalid value';
  }
  if (Object.keys(issues).length > 0) throw new InvalidParametersError(issues);
  const statements: Statement[] = [];
  for (const [key, newValue] of parsedValues) {
    statements.push(...writeStatements(tenant, key, newValue, await getParameter(tenant, key)));
  }
  if (statements.length > 0) await tenant.db.batch(statements);
  return parsedValues.map(([key]) => key);
}

/** Changes of one parameter, newest first. */
export async function parameterHistory(
  tenant: Tenant,
  key: ParameterKey
): Promise<ParameterChange[]> {
  const rows = await tenant.db.query<{
    id: string;
    at: string;
    userId: string | null;
    userName: string | null;
    userEmail: string | null;
    details: { oldValue?: unknown; newValue?: unknown } | null;
  }>(
    `SELECT a.id, a.created_at AS at, a.user_id AS "userId", u.name AS "userName",
            u.email AS "userEmail", a.details
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.organisation_id = $1 AND a.action = $2 AND a.object_type = 'parameter' AND a.object_id = $3
     ORDER BY a.seq DESC`,
    [tenant.organisationId, PARAMETER_CHANGED, key]
  );
  return rows.map(({ details, ...rest }) => ({
    ...rest,
    oldValue: details?.oldValue ?? null,
    newValue: details?.newValue ?? null,
  }));
}

/** The three-way-match tolerance in %, as it is right now. The match calls this when it runs. */
export function threeWayMatchTolerance(tenant: Tenant): Promise<number> {
  return getParameter(tenant, 'three_way_match_tolerance_pct');
}

/** The tolerances of the invoice recalculation (amounts absolute, quantities in %), as they are right now. */
export async function invoiceRecalcTolerance(
  tenant: Tenant
): Promise<{ amount: string; quantityPct: string }> {
  const [amount, quantityPct] = await Promise.all([
    getParameter(tenant, 'invoice_recalc_amount_tolerance'),
    getParameter(tenant, 'invoice_recalc_quantity_tolerance_pct'),
  ]);
  return { amount, quantityPct };
}
