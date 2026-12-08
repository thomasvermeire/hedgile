import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import {
  type MetalInput,
  type MetalReferenceView,
  type MetalView,
  type ReferenceInput,
} from './markets.js';

export { metalInput, metalRenameInput, referenceInput } from './markets.js';
export type { MetalInput, ReferenceInput } from './markets.js';

export class MetalInUseError extends Error {
  constructor(
    readonly metalName: string,
    readonly reasons: string[]
  ) {
    super(`${metalName} cannot be deleted: ${reasons.join(' ')}`);
    this.name = 'MetalInUseError';
  }
}

/** A symbol, metal name or reference name that the organisation already uses. */
export class DuplicateError extends Error {
  constructor(
    readonly field: 'symbol' | 'name',
    message: string
  ) {
    super(message);
    this.name = 'DuplicateError';
  }
}

interface ReferenceRow {
  id: string;
  metalId: string;
  name: string;
  source: string;
  sourceType: MetalReferenceView['sourceType'];
  priceUnit: MetalReferenceView['priceUnit'];
  active: boolean;
}

const referenceColumns = `id, metal_id AS "metalId", name, source, source_type AS "sourceType", price_unit AS "priceUnit", active`;

/** Every metal of the organisation with its references; book metals first. */
export async function listMetals(tenant: Tenant): Promise<MetalView[]> {
  const [metals, references] = await Promise.all([
    tenant.db.query<{ id: string; symbol: string; name: string; isBook: boolean }>(
      `SELECT m.id, m.symbol, m.name,
         EXISTS (SELECT 1 FROM book_metals b WHERE b.organisation_id = m.organisation_id AND b.metal_id = m.id) AS "isBook"
       FROM metals m WHERE m.organisation_id = $1
       ORDER BY "isBook" DESC, m.name`,
      [tenant.organisationId]
    ),
    tenant.db.query<ReferenceRow>(
      `SELECT ${referenceColumns} FROM metal_references
       WHERE organisation_id = $1 AND metal_id IS NOT NULL ORDER BY name`,
      [tenant.organisationId]
    ),
  ]);
  return metals.map((m) => ({
    id: m.id,
    symbol: m.symbol,
    name: m.name,
    isBook: m.isBook,
    references: references.filter((r) => r.metalId === m.id),
  }));
}

export async function getMetal(tenant: Tenant, id: string): Promise<MetalView | null> {
  return (await listMetals(tenant)).find((m) => m.id === id) ?? null;
}

export async function getMetalReference(
  tenant: Tenant,
  id: string
): Promise<MetalReferenceView | null> {
  return tenant.db.first<ReferenceRow>(
    `SELECT ${referenceColumns} FROM metal_references
     WHERE organisation_id = $1 AND id = $2 AND metal_id IS NOT NULL`,
    [tenant.organisationId, id]
  );
}

/**
 * Why a metal cannot be deleted; empty when nothing uses it. Later modules
 * (transactions, prices) add their own reasons here.
 */
export async function metalUsage(tenant: Tenant, metalId: string): Promise<string[]> {
  const reasons: string[] = [];
  const book = await tenant.db.first(
    'SELECT id FROM book_metals WHERE organisation_id = $1 AND metal_id = $2',
    [tenant.organisationId, metalId]
  );
  if (book) reasons.push('It is a book metal (Settings > Books).');
  const results = await tenant.db.query<{ name: string }>(
    `SELECT name FROM metal_references
     WHERE organisation_id = $1 AND metal_id = $2 AND active = TRUE ORDER BY name`,
    [tenant.organisationId, metalId]
  );
  if (results.length > 0) {
    reasons.push(
      `It has active ${results.length === 1 ? 'reference' : 'references'}: ${results
        .map((r) => r.name)
        .join(', ')}.`
    );
  }
  const prices = await tenant.db.first<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM prices p JOIN metal_references r ON r.id = p.metal_reference_id
     WHERE p.organisation_id = $1 AND r.metal_id = $2`,
    [tenant.organisationId, metalId]
  );
  if (prices && prices.n > 0)
    reasons.push(`It has ${prices.n} ${prices.n === 1 ? 'price' : 'prices'} (Market Data).`);
  const priced = await tenant.db.first<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM contract_pricing_conditions pc
       JOIN metal_references r ON r.id = pc.metal_reference_id
      WHERE pc.organisation_id = $1 AND r.metal_id = $2`,
    [tenant.organisationId, metalId]
  );
  if (priced && priced.n > 0) {
    reasons.push(
      `It is priced in ${priced.n} contract ${priced.n === 1 ? 'condition' : 'conditions'}.`
    );
  }
  return reasons;
}

async function assertMetalFree(
  tenant: Tenant,
  input: { symbol?: string; name?: string },
  exceptId?: string
): Promise<void> {
  const results = await tenant.db.query<{ id: string; symbol: string; name: string }>(
    'SELECT id, symbol, name FROM metals WHERE organisation_id = $1',
    [tenant.organisationId]
  );
  for (const m of results) {
    if (m.id === exceptId) continue;
    if (input.symbol && m.symbol.toLowerCase() === input.symbol.toLowerCase()) {
      throw new DuplicateError('symbol', `The symbol ${m.symbol} is already used by ${m.name}`);
    }
    if (input.name && m.name.toLowerCase() === input.name.toLowerCase()) {
      throw new DuplicateError('name', `A metal called ${m.name} already exists`);
    }
  }
}

/** Add a market-only metal (it becomes a book metal in Settings > Books). */
export async function createMetal(tenant: Tenant, input: MetalInput): Promise<string> {
  requireAdmin(tenant);
  await assertMetalFree(tenant, input);
  const id = newId('mtl');
  await tenant.db.batch([
    sql(
      'INSERT INTO metals (id, organisation_id, symbol, name) VALUES ($1, $2, $3, $4)',
      id,
      tenant.organisationId,
      input.symbol,
      input.name
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'metal.created',
      objectType: 'metal',
      objectId: id,
      details: { symbol: input.symbol, name: input.name },
    }),
  ]);
  return id;
}

/** Returns false when the metal is not in this organisation. */
export async function renameMetal(tenant: Tenant, id: string, name: string): Promise<boolean> {
  requireAdmin(tenant);
  const metal = await getMetal(tenant, id);
  if (!metal) return false;
  await assertMetalFree(tenant, { name }, id);
  await tenant.db.batch([
    sql(
      'UPDATE metals SET name = $1 WHERE organisation_id = $2 AND id = $3',
      name,
      tenant.organisationId,
      id
    ),
    // The menu lists references by metal name.
    sql(
      'UPDATE metal_references SET metal = $1 WHERE organisation_id = $2 AND metal_id = $3',
      name,
      tenant.organisationId,
      id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'metal.renamed',
      objectType: 'metal',
      objectId: id,
      details: { from: metal.name, to: name },
    }),
  ]);
  return true;
}

/**
 * Delete a metal and its inactive references. Throws MetalInUseError with the
 * reasons when the metal is in use; returns false when it is not in this organisation.
 */
export async function deleteMetal(tenant: Tenant, id: string): Promise<boolean> {
  requireAdmin(tenant);
  const metal = await getMetal(tenant, id);
  if (!metal) return false;
  const reasons = await metalUsage(tenant, id);
  if (reasons.length > 0) throw new MetalInUseError(metal.name, reasons);
  await tenant.db.batch([
    sql(
      'DELETE FROM metal_references WHERE organisation_id = $1 AND metal_id = $2',
      tenant.organisationId,
      id
    ),
    sql('DELETE FROM metals WHERE organisation_id = $1 AND id = $2', tenant.organisationId, id),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'metal.deleted',
      objectType: 'metal',
      objectId: id,
      details: { symbol: metal.symbol, name: metal.name },
    }),
  ]);
  return true;
}

async function assertReferenceNameFree(
  tenant: Tenant,
  name: string,
  exceptId?: string
): Promise<void> {
  const results = await tenant.db.query<{ id: string }>(
    'SELECT id FROM metal_references WHERE organisation_id = $1 AND lower(name) = lower($2)',
    [tenant.organisationId, name]
  );
  if (results.some((r) => r.id !== exceptId)) {
    throw new DuplicateError('name', `A reference called ${name} already exists`);
  }
}

/** Returns the new id, or null when the metal is not in this organisation. */
export async function addReference(
  tenant: Tenant,
  metalId: string,
  input: ReferenceInput
): Promise<string | null> {
  requireAdmin(tenant);
  const metal = await getMetal(tenant, metalId);
  if (!metal) return null;
  await assertReferenceNameFree(tenant, input.name);
  const id = newId('ref');
  await tenant.db.batch([
    sql(
      `INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, active, price_unit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      id,
      tenant.organisationId,
      metal.name,
      metalId,
      input.name,
      input.source,
      input.sourceType,
      input.active,
      input.priceUnit ?? 'kg'
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'metal_reference.created',
      objectType: 'metal_reference',
      objectId: id,
      details: { metal: metal.name, ...input },
    }),
  ]);
  return id;
}

/** Returns false when the reference is not in this organisation. */
export async function updateReference(
  tenant: Tenant,
  id: string,
  input: ReferenceInput
): Promise<boolean> {
  requireAdmin(tenant);
  const before = await getMetalReference(tenant, id);
  if (!before) return false;
  await assertReferenceNameFree(tenant, input.name, id);
  await tenant.db.batch([
    sql(
      `UPDATE metal_references SET name = $1, source = $2, source_type = $3, active = $4,
         price_unit = COALESCE($7, price_unit)
       WHERE organisation_id = $5 AND id = $6`,
      input.name,
      input.source,
      input.sourceType,
      input.active,
      tenant.organisationId,
      id,
      input.priceUnit ?? null
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'metal_reference.updated',
      objectType: 'metal_reference',
      objectId: id,
      details: {
        from: {
          name: before.name,
          source: before.source,
          sourceType: before.sourceType,
          priceUnit: before.priceUnit,
          active: before.active,
        },
        to: input,
      },
    }),
  ]);
  return true;
}
