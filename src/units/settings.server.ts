import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { getParameter, setParameter } from '../parameters/parameters.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import type { RoundingRules } from './decimal.js';
import {
  BASE_UNIT,
  conversionsInput,
  defaultUnitRows,
  newUnitInput,
  roundingInput,
  type ConversionsInput,
  type NewUnitInput,
  type RoundingInput,
  type UnitChange,
  type UnitRow,
} from './inputs.js';
import type { ConversionTable, UnitSettings } from './units.js';

export { type UnitChange, type UnitRow } from './inputs.js';

/** A field of the units settings is wrong; `field` is the unit code or the form field. */
export class UnitInputError extends Error {
  constructor(
    public readonly field: string,
    message: string
  ) {
    super(message);
    this.name = 'UnitInputError';
  }
}

interface Row {
  code: string;
  name: string;
  factor: string;
}

/** The organisation's units (kg first); the default units when it has none stored. */
export async function listUnits(tenant: Tenant): Promise<UnitRow[]> {
  const rows = await tenant.db.query<Row>(
    `SELECT code, name, factor FROM organisation_units
      WHERE organisation_id = $1 ORDER BY sort_order, code`,
    [tenant.organisationId]
  );
  if (rows.length === 0) return defaultUnitRows;
  return rows.map((r) => ({ ...r, base: r.code === BASE_UNIT }));
}

/** unit code -> units per 1 kg, as it is right now (read at the moment of use, never cached). */
export async function getConversionTable(tenant: Tenant): Promise<ConversionTable> {
  return Object.fromEntries((await listUnits(tenant)).map((u) => [u.code, u.factor]));
}

/** The rounding rules, as they are right now. */
export async function getRoundingRules(tenant: Tenant): Promise<RoundingRules> {
  const [valueDecimals, quantityDecimals, tie] = await Promise.all([
    getParameter(tenant, 'value_decimals'),
    getParameter(tenant, 'quantity_decimals'),
    getParameter(tenant, 'rounding_tie'),
  ]);
  return { valueDecimals, quantityDecimals, tie };
}

/** The conversions and rounding rules every calculation reads when it runs. */
export async function getUnitSettings(tenant: Tenant): Promise<UnitSettings> {
  return { table: await getConversionTable(tenant), rounding: await getRoundingRules(tenant) };
}

function factorStatements(
  tenant: Tenant,
  code: string,
  oldFactor: string | null,
  newFactor: string,
  name: string
): Statement[] {
  return [
    provenanceStatement(tenant, {
      objectType: 'unit',
      objectId: code,
      field: 'factor',
      value: newFactor,
      trigger: 'manual',
      mode: 'manual',
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: oldFactor === null ? 'unit.added' : 'unit.factor_changed',
      objectType: 'unit',
      objectId: code,
      details: { code, name, oldFactor, newFactor },
    }),
  ];
}

/** Inserts the default units when the organisation has none stored yet (inside a batch). */
function ensureUnits(tenant: Tenant): Statement {
  return sql(
    `INSERT INTO organisation_units (organisation_id, code, name, factor, sort_order)
     SELECT $1, u.code, u.name, u.factor, u.sort_order
       FROM (VALUES ('kg', 'Kilogram', '1', 0), ('lb', 'Pound', '2.20462262', 1),
                    ('mt', 'Metric tonne', '0.001', 2)) AS u (code, name, factor, sort_order)
      WHERE NOT EXISTS (SELECT 1 FROM organisation_units WHERE organisation_id = $1)`,
    tenant.organisationId
  );
}

/**
 * Admin only. Saves the factors of existing units; kg is the base and only accepts 1. Each factor
 * that changed is logged (audit with the old and new value, and provenance) in the same batch.
 * Throws UnitInputError on the unit code (an unknown unit, or kg with another factor).
 */
export async function saveConversions(tenant: Tenant, raw: ConversionsInput): Promise<void> {
  requireAdmin(tenant);
  const input = conversionsInput.parse(raw);
  const current = new Map((await listUnits(tenant)).map((u) => [u.code, u]));
  const statements: Statement[] = [ensureUnits(tenant)];
  for (const { code, factor } of input.units) {
    const unit = current.get(code);
    if (!unit) throw new UnitInputError(code, `Unknown unit ${code}`);
    if (unit.base) {
      if (factor !== '1' && !/^1(\.0+)?$/.test(factor)) {
        throw new UnitInputError(code, 'kg is the base unit; its factor is always 1');
      }
      continue;
    }
    if (unit.factor === factor) continue;
    statements.push(
      sql(
        'UPDATE organisation_units SET factor = $1 WHERE organisation_id = $2 AND code = $3',
        factor,
        tenant.organisationId,
        code
      ),
      ...factorStatements(tenant, code, unit.factor, factor, unit.name)
    );
  }
  if (statements.length > 1) await tenant.db.batch(statements);
}

/** Admin only. Adds a unit with its factor per 1 kg; throws UnitInputError when the code exists. */
export async function addUnit(tenant: Tenant, raw: NewUnitInput): Promise<void> {
  requireAdmin(tenant);
  const input = newUnitInput.parse(raw);
  const units = await listUnits(tenant);
  if (units.some((u) => u.code === input.code)) {
    throw new UnitInputError('code', `The unit ${input.code} already exists`);
  }
  const sortOrder = units.length;
  await tenant.db.batch([
    ensureUnits(tenant),
    sql(
      `INSERT INTO organisation_units (organisation_id, code, name, factor, sort_order)
       VALUES ($1, $2, $3, $4, $5)`,
      tenant.organisationId,
      input.code,
      input.name,
      input.factor,
      sortOrder
    ),
    ...factorStatements(tenant, input.code, null, input.factor, input.name),
  ]);
}

/**
 * Admin only. Saves the rounding rules as organisation parameters (each change is audited as
 * `parameter.changed` with the old and new value). Rounding still happens once, at the end.
 */
export async function saveRounding(tenant: Tenant, raw: unknown): Promise<RoundingRules> {
  requireAdmin(tenant);
  const input: RoundingInput = roundingInput.parse(raw);
  const current = await getRoundingRules(tenant);
  if (current.valueDecimals !== input.valueDecimals) {
    await setParameter(tenant, 'value_decimals', input.valueDecimals);
  }
  if (current.quantityDecimals !== input.quantityDecimals) {
    await setParameter(tenant, 'quantity_decimals', input.quantityDecimals);
  }
  if (current.tie !== input.tie) await setParameter(tenant, 'rounding_tie', input.tie);
  return getRoundingRules(tenant);
}

/** Recent changes of the conversions and rounding rules, newest first. */
export async function listUnitChanges(tenant: Tenant, limit = 20): Promise<UnitChange[]> {
  return tenant.db.query<UnitChange>(
    `SELECT a.id, a.created_at AS at, a.action, a.object_id AS "objectId",
            u.name AS "userName", u.email AS "userEmail", a.details
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.organisation_id = $1
        AND (a.action LIKE 'unit.%'
             OR (a.action = 'parameter.changed'
                 AND a.object_id IN ('value_decimals', 'quantity_decimals', 'rounding_tie')))
      ORDER BY a.seq DESC LIMIT $2`,
    [tenant.organisationId, limit]
  );
}
