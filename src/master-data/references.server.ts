import type { Tenant } from '../tenancy/tenant.js';

export interface MetalReferenceRow {
  id: string;
  metal: string;
  name: string;
  source: string;
}

export async function listActiveReferences(tenant: Tenant): Promise<MetalReferenceRow[]> {
  return tenant.db.query<MetalReferenceRow>(
    'SELECT id, metal, name, source FROM metal_references WHERE organisation_id = $1 AND active = TRUE ORDER BY metal, name',
    [tenant.organisationId]
  );
}

export async function getReference(tenant: Tenant, id: string): Promise<MetalReferenceRow | null> {
  return tenant.db.first<MetalReferenceRow>(
    'SELECT id, metal, name, source FROM metal_references WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, id]
  );
}
