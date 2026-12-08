import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  plantInput,
  plantUpdateInput,
  storageLocationInput,
  type Plant,
  type PlantInput,
  type PlantUpdateInput,
  type StorageLocation,
  type StorageLocationInput,
  type StorageLocationOption,
} from './plants.js';

export { plantInput, plantUpdateInput, storageLocationInput };
export type {
  Plant,
  PlantInput,
  PlantUpdateInput,
  StorageLocation,
  StorageLocationInput,
  StorageLocationOption,
};

export class DuplicateCodeError extends Error {
  constructor(what: 'plant' | 'storage location') {
    super(`Another ${what} already has this code`);
    this.name = 'DuplicateCodeError';
  }
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '23505' || /duplicate key|unique constraint/i.test(String(error));
}

type PlantRow = Omit<Plant, 'storageLocations'>;

const plantColumns = `id, company_id AS "companyId", internal_number AS "internalNumber", code,
  description, address`;
const locationColumns = `id, plant_id AS "plantId", code, description`;

async function withLocations(tenant: Tenant, rows: PlantRow[]): Promise<Plant[]> {
  const locations = await tenant.db.query<StorageLocation>(
    `SELECT ${locationColumns} FROM storage_locations WHERE organisation_id = $1 ORDER BY code`,
    [tenant.organisationId]
  );
  return rows.map((p) => ({
    ...p,
    storageLocations: locations.filter((l) => l.plantId === p.id),
  }));
}

/** Plants (with their storage locations) of the organisation, optionally of one company. */
export async function listPlants(tenant: Tenant, companyId?: string): Promise<Plant[]> {
  const rows = companyId
    ? await tenant.db.query<PlantRow>(
        `SELECT ${plantColumns} FROM plants WHERE organisation_id = $1 AND company_id = $2
           ORDER BY internal_number`,
        [tenant.organisationId, companyId]
      )
    : await tenant.db.query<PlantRow>(
        `SELECT ${plantColumns} FROM plants WHERE organisation_id = $1
           ORDER BY company_id, internal_number`,
        [tenant.organisationId]
      );
  return withLocations(tenant, rows);
}

export async function getPlant(tenant: Tenant, id: string): Promise<Plant | null> {
  const row = await tenant.db.first<PlantRow>(
    `SELECT ${plantColumns} FROM plants WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
  if (!row) return null;
  return (await withLocations(tenant, [row]))[0] ?? null;
}

export async function getStorageLocation(
  tenant: Tenant,
  id: string
): Promise<StorageLocation | null> {
  return tenant.db.first<StorageLocation>(
    `SELECT ${locationColumns} FROM storage_locations WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

/** What a goods receipt lets the user pick: every storage location with its plant and company. */
export async function listStorageLocationOptions(tenant: Tenant): Promise<StorageLocationOption[]> {
  return tenant.db.query<StorageLocationOption>(
    `SELECT l.id, p.code || ' / ' || l.code || ' · ' || l.description AS label,
            p.id AS "plantId", p.company_id AS "companyId"
       FROM storage_locations l
       JOIN plants p ON p.id = l.plant_id AND p.organisation_id = l.organisation_id
      WHERE l.organisation_id = $1
      ORDER BY p.company_id, p.internal_number, l.code`,
    [tenant.organisationId]
  );
}

/** Create a plant; null when the company is not in the organisation. */
export async function createPlant(tenant: Tenant, input: PlantInput): Promise<string | null> {
  const company = await tenant.db.first<{ id: string }>(
    'SELECT id FROM companies WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, input.companyId]
  );
  if (!company) return null;
  const id = newId('plt');
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO plants (id, organisation_id, company_id, internal_number, code, description, address)
         VALUES ($1, $2, $3,
           (SELECT COALESCE(MAX(internal_number), 0) + 1 FROM plants WHERE company_id = $3),
           $4, $5, $6)`,
        id,
        tenant.organisationId,
        input.companyId,
        input.code,
        input.description,
        input.address ?? null
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'plant.created',
        objectType: 'plant',
        objectId: id,
      }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError('plant');
    throw error;
  }
  return id;
}

export async function updatePlant(
  tenant: Tenant,
  id: string,
  input: PlantUpdateInput
): Promise<boolean> {
  try {
    const rows = await tenant.db.query(
      `UPDATE plants SET code = $1, description = $2, address = $3, updated_at = now_iso()
         WHERE organisation_id = $4 AND id = $5 RETURNING id`,
      [input.code, input.description, input.address ?? null, tenant.organisationId, id]
    );
    if (rows.length === 0) return false;
    await tenant.db.batch([
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'plant.updated',
        objectType: 'plant',
        objectId: id,
      }),
    ]);
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError('plant');
    throw error;
  }
}

/** Add a storage location to a plant; null when the plant is not in the organisation. */
export async function createStorageLocation(
  tenant: Tenant,
  plantId: string,
  input: StorageLocationInput
): Promise<string | null> {
  const plant = await tenant.db.first<{ id: string }>(
    'SELECT id FROM plants WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, plantId]
  );
  if (!plant) return null;
  const id = newId('sloc');
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO storage_locations (id, organisation_id, plant_id, code, description)
         VALUES ($1, $2, $3, $4, $5)`,
        id,
        tenant.organisationId,
        plantId,
        input.code,
        input.description
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'storage_location.created',
        objectType: 'storage_location',
        objectId: id,
      }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError('storage location');
    throw error;
  }
  return id;
}

export async function updateStorageLocation(
  tenant: Tenant,
  id: string,
  input: StorageLocationInput
): Promise<boolean> {
  try {
    const rows = await tenant.db.query(
      `UPDATE storage_locations SET code = $1, description = $2, updated_at = now_iso()
         WHERE organisation_id = $3 AND id = $4 RETURNING id`,
      [input.code, input.description, tenant.organisationId, id]
    );
    if (rows.length === 0) return false;
    await tenant.db.batch([
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'storage_location.updated',
        objectType: 'storage_location',
        objectId: id,
      }),
    ]);
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) throw new DuplicateCodeError('storage location');
    throw error;
  }
}
