import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  materialInput,
  TYPICAL_ANALYSIS_STAGE,
  type AnalysisLine,
  type Material,
  type MaterialDetail,
  type MaterialInput,
} from './materials.js';

export { materialInput };
export type { AnalysisLine, Material, MaterialDetail, MaterialInput };

export class DuplicateCodeError extends Error {
  constructor() {
    super('Another material already has this code');
    this.name = 'DuplicateCodeError';
  }
}

export class DuplicateInternalNumberError extends Error {
  constructor() {
    super('Another material already has this internal number');
    this.name = 'DuplicateInternalNumberError';
  }
}

function rethrow(error: unknown): never {
  const text = String(error);
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23505' || /duplicate key|unique constraint/i.test(text)) {
    if (/internal_number/.test(text)) throw new DuplicateInternalNumberError();
    throw new DuplicateCodeError();
  }
  throw error;
}

export async function listMaterials(tenant: Tenant): Promise<Material[]> {
  return tenant.db.query<Material>(
    'SELECT id, code, name, metal FROM materials WHERE organisation_id = $1 ORDER BY code',
    [tenant.organisationId]
  );
}

type DetailRow = Omit<MaterialDetail, 'payableMetals' | 'typicalAnalysis'>;

async function typicalAnalysis(tenant: Tenant, materialId: string): Promise<AnalysisLine[]> {
  return tenant.db.query<AnalysisLine>(
    `SELECT element, trim_scale(percentage)::text AS percentage, basis
       FROM material_typical_analysis
      WHERE organisation_id = $1 AND material_id = $2 ORDER BY sort_order`,
    [tenant.organisationId, materialId]
  );
}

/** True when the material is this organisation's (one read; `getMaterial` reads its details too). */
export async function materialExists(tenant: Tenant, id: string): Promise<boolean> {
  return (
    (await tenant.db.first(`SELECT 1 FROM materials WHERE organisation_id = $1 AND id = $2`, [
      tenant.organisationId,
      id,
    ])) !== null
  );
}

export async function getMaterial(tenant: Tenant, id: string): Promise<MaterialDetail | null> {
  const row = await tenant.db.first<DetailRow>(
    `SELECT id, code, name, metal, internal_number AS "internalNumber",
            product_family AS "productFamily", subgroup, stock_uom AS "stockUom",
            trim_scale(min_stock)::text AS "minStock", lead_time_days AS "leadTimeDays",
            trim_scale(min_reorder)::text AS "minReorder", dangerous_goods AS "dangerousGoods"
       FROM materials WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
  if (!row) return null;
  const [payable, analysis] = await Promise.all([
    tenant.db.query<{ symbol: string }>(
      `SELECT symbol FROM material_payable_metals
        WHERE organisation_id = $1 AND material_id = $2 ORDER BY sort_order`,
      [tenant.organisationId, id]
    ),
    typicalAnalysis(tenant, id),
  ]);
  return { ...row, payableMetals: payable.map((p) => p.symbol), typicalAnalysis: analysis };
}

/** The child rows (payable metals, typical analysis) of a material. */
function childStatements(tenant: Tenant, id: string, input: MaterialInput): Statement[] {
  return [
    ...input.payableMetals.map((symbol, i) =>
      sql(
        `INSERT INTO material_payable_metals (id, organisation_id, material_id, symbol, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        newId('mpm'),
        tenant.organisationId,
        id,
        symbol,
        i
      )
    ),
    ...input.typicalAnalysis.map((line, i) =>
      sql(
        `INSERT INTO material_typical_analysis
           (id, organisation_id, material_id, element, percentage, basis, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        newId('mta'),
        tenant.organisationId,
        id,
        line.element,
        line.percentage,
        line.basis,
        i
      )
    ),
  ];
}

export async function createMaterial(tenant: Tenant, input: MaterialInput): Promise<string> {
  const id = newId('mat');
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO materials (id, organisation_id, code, name, metal, internal_number, product_family,
                                subgroup, stock_uom, min_stock, lead_time_days, min_reorder)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        id,
        tenant.organisationId,
        input.code,
        input.name,
        input.metal,
        input.internalNumber,
        input.productFamily,
        input.subgroup,
        input.stockUom,
        input.minStock,
        input.leadTimeDays,
        input.minReorder
      ),
      ...childStatements(tenant, id, input),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'material.created',
        objectType: 'material',
        objectId: id,
      }),
    ]);
  } catch (error) {
    rethrow(error);
  }
  return id;
}

export async function updateMaterial(
  tenant: Tenant,
  id: string,
  input: MaterialInput
): Promise<boolean> {
  const exists = await tenant.db.first(
    'SELECT id FROM materials WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, id]
  );
  if (!exists) return false;
  try {
    await tenant.db.batch([
      sql(
        `UPDATE materials SET code = $1, name = $2, metal = $3, internal_number = $4,
                product_family = $5, subgroup = $6, stock_uom = $7, min_stock = $8,
                lead_time_days = $9, min_reorder = $10, updated_at = now_iso()
          WHERE organisation_id = $11 AND id = $12`,
        input.code,
        input.name,
        input.metal,
        input.internalNumber,
        input.productFamily,
        input.subgroup,
        input.stockUom,
        input.minStock,
        input.leadTimeDays,
        input.minReorder,
        tenant.organisationId,
        id
      ),
      sql(
        'DELETE FROM material_payable_metals WHERE organisation_id = $1 AND material_id = $2',
        tenant.organisationId,
        id
      ),
      sql(
        'DELETE FROM material_typical_analysis WHERE organisation_id = $1 AND material_id = $2',
        tenant.organisationId,
        id
      ),
      ...childStatements(tenant, id, input),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'material.updated',
        objectType: 'material',
        objectId: id,
      }),
    ]);
  } catch (error) {
    rethrow(error);
  }
  return true;
}

export interface DefaultQuality {
  /** The stage the quality defaults to; null when TA is not an active stage of the organisation. */
  stage: { id: string; code: string; name: string } | null;
  lines: AnalysisLine[];
}

/**
 * The quality a contract item starts with for a material: the material's typical analysis under
 * stage TA. Contract items (later epics) call this when a material is picked; the user may then
 * edit the values. Null when the material is not in the organisation. When the TA stage is not
 * active the item gets no default.
 */
export async function defaultQualityFromTypicalAnalysis(
  tenant: Tenant,
  materialId: string
): Promise<DefaultQuality | null> {
  const material = await tenant.db.first<{ id: string }>(
    'SELECT id FROM materials WHERE organisation_id = $1 AND id = $2',
    [tenant.organisationId, materialId]
  );
  if (!material) return null;
  const stage = await tenant.db.first<{ id: string; code: string; name: string }>(
    `SELECT id, code, name FROM quality_stages
      WHERE organisation_id = $1 AND code = $2 AND status = 'active'`,
    [tenant.organisationId, TYPICAL_ANALYSIS_STAGE]
  );
  if (!stage) return { stage: null, lines: [] };
  return { stage, lines: await typicalAnalysis(tenant, materialId) };
}

/** The typical analysis of every material of the organisation, by material id (for the cards). */
export async function listTypicalAnalyses(tenant: Tenant): Promise<Record<string, AnalysisLine[]>> {
  const rows = await tenant.db.query<AnalysisLine & { materialId: string }>(
    `SELECT material_id AS "materialId", element, trim_scale(percentage)::text AS percentage, basis
       FROM material_typical_analysis WHERE organisation_id = $1 ORDER BY material_id, sort_order`,
    [tenant.organisationId]
  );
  const byMaterial: Record<string, AnalysisLine[]> = {};
  for (const { materialId, ...line } of rows) (byMaterial[materialId] ??= []).push(line);
  return byMaterial;
}

/** The list row of the Materials page: the material, when it was created and its payable metals. */
export interface MaterialListRow extends Material {
  createdAt: string;
  payableMetals: string[];
}

export async function listMaterialRows(tenant: Tenant): Promise<MaterialListRow[]> {
  const [materials, payable] = await Promise.all([
    tenant.db.query<Material & { createdAt: string }>(
      `SELECT id, code, name, metal, created_at AS "createdAt"
         FROM materials WHERE organisation_id = $1 ORDER BY code`,
      [tenant.organisationId]
    ),
    tenant.db.query<{ materialId: string; symbol: string }>(
      `SELECT material_id AS "materialId", symbol FROM material_payable_metals
        WHERE organisation_id = $1 ORDER BY material_id, sort_order`,
      [tenant.organisationId]
    ),
  ]);
  const byMaterial = new Map<string, string[]>();
  for (const { materialId, symbol } of payable) {
    byMaterial.set(materialId, [...(byMaterial.get(materialId) ?? []), symbol]);
  }
  return materials.map((m) => ({ ...m, payableMetals: byMaterial.get(m.id) ?? [] }));
}
