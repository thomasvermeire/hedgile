import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import { materialInput, type Material, type MaterialInput } from './materials.js';

export { materialInput };
export type { Material, MaterialInput };

export class DuplicateCodeError extends Error {
  constructor() {
    super('Another material already has this code');
    this.name = 'DuplicateCodeError';
  }
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '23505' || /duplicate key|unique constraint/i.test(String(error));
}

export async function listMaterials(tenant: Tenant): Promise<Material[]> {
  return tenant.db.query<Material>(
    'SELECT id, code, name, metal FROM materials WHERE organisation_id = $1 ORDER BY code',
    [tenant.organisationId]
  );
}

export async function getMaterial(tenant: Tenant, id: string): Promise<Material | null> {
  return tenant.db.first<Material>(
    'SELECT id, code, name, metal FROM materials WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, id]
  );
}

export async function createMaterial(tenant: Tenant, input: MaterialInput): Promise<string> {
  const id = newId('mat');
  try {
    await tenant.db.batch([
      sql(
        'INSERT INTO materials (id, organisation_id, code, name, metal) VALUES ($1, $2, $3, $4, $5)',
        id,
        tenant.organisationId,
        input.code,
        input.name,
        input.metal
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'material.created',
        objectType: 'material',
        objectId: id,
      }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError();
    throw error;
  }
  return id;
}

export async function updateMaterial(
  tenant: Tenant,
  id: string,
  input: MaterialInput
): Promise<boolean> {
  try {
    const rows = await tenant.db.query(
      `UPDATE materials SET code = $1, name = $2, metal = $3, updated_at = now_iso()
         WHERE organisation_id = $4 AND id = $5 RETURNING id`,
      [input.code, input.name, input.metal, tenant.organisationId, id]
    );
    if (rows.length === 0) return false;
    await tenant.db.batch([
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'material.updated',
        objectType: 'material',
        objectId: id,
      }),
    ]);
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError();
    throw error;
  }
}
