import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import type { NewStageInput, QualityStage, StageInput, StageStatus } from './stages.js';

export {
  newStageInput,
  stageInput,
  type NewStageInput,
  type QualityStage,
  type StageInput,
  type StageStatus,
} from './stages.js';

/**
 * Rules for locked stages: a locked stage is a pre-set stage that is not
 * available yet. It is shown with a lock and users cannot activate it; only
 * active <-> inactive is possible, and only for unlocked stages. Its name,
 * description and order can still be edited. Stages users add start active.
 */
export class StageCodeTakenError extends Error {
  constructor(code: string) {
    super(`A quality stage with code ${code} already exists`);
    this.name = 'StageCodeTakenError';
  }
}

export class StageLockedError extends Error {
  constructor() {
    super('A locked stage cannot be activated or deactivated');
    this.name = 'StageLockedError';
  }
}

const columns = 'id, code, name, description, status, sort_order AS "sortOrder"';

export async function listQualityStages(tenant: Tenant): Promise<QualityStage[]> {
  return tenant.db.query<QualityStage>(
    `SELECT ${columns} FROM quality_stages WHERE organisation_id = $1 ORDER BY sort_order, code`,
    [tenant.organisationId]
  );
}

/** The stages later quality modules may offer: active ones, in order. */
export async function activeQualityStages(tenant: Tenant): Promise<QualityStage[]> {
  return tenant.db.query<QualityStage>(
    `SELECT ${columns} FROM quality_stages
       WHERE organisation_id = $1 AND status = 'active' ORDER BY sort_order, code`,
    [tenant.organisationId]
  );
}

export async function getQualityStage(tenant: Tenant, id: string): Promise<QualityStage | null> {
  return tenant.db.first<QualityStage>(
    `SELECT ${columns} FROM quality_stages WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

/** Add a stage (admin only). It starts active. Throws StageCodeTakenError on a duplicate code. */
export async function addQualityStage(tenant: Tenant, input: NewStageInput): Promise<string> {
  requireAdmin(tenant);
  const taken = await tenant.db.first(
    'SELECT 1 FROM quality_stages WHERE organisation_id = $1 AND code = $2',
    [tenant.organisationId, input.code]
  );
  if (taken) throw new StageCodeTakenError(input.code);
  const id = newId('qs');
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO quality_stages (id, organisation_id, code, name, description, status, sort_order)
         VALUES ($1, $2, $3, $4, $5, 'active',
           COALESCE($6::int, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM quality_stages WHERE organisation_id = $2)))`,
        id,
        tenant.organisationId,
        input.code,
        input.name,
        input.description,
        input.sortOrder ?? null
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'quality_stage.created',
        objectType: 'quality_stage',
        objectId: id,
        details: { code: input.code, name: input.name },
      }),
    ]);
  } catch (error) {
    // A concurrent add of the same code loses the unique constraint.
    if (error instanceof Error && /duplicate key|unique/i.test(error.message)) {
      throw new StageCodeTakenError(input.code);
    }
    throw error;
  }
  return id;
}

/** Edit name, description and order (admin only). False when the stage is not in this organisation. */
export async function updateQualityStage(
  tenant: Tenant,
  id: string,
  input: StageInput
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await getQualityStage(tenant, id);
  if (!current) return false;
  await tenant.db.batch([
    sql(
      `UPDATE quality_stages SET name = $1, description = $2, sort_order = $3
         WHERE organisation_id = $4 AND id = $5`,
      input.name,
      input.description,
      input.sortOrder ?? current.sortOrder,
      tenant.organisationId,
      id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'quality_stage.updated',
      objectType: 'quality_stage',
      objectId: id,
      details: { code: current.code },
    }),
  ]);
  return true;
}

/**
 * Activate or deactivate a stage (admin only). A locked stage cannot be
 * changed (StageLockedError). False when the stage is not in this organisation.
 */
export async function setQualityStageActive(
  tenant: Tenant,
  id: string,
  active: boolean
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await getQualityStage(tenant, id);
  if (!current) return false;
  if (current.status === 'locked') throw new StageLockedError();
  const status: StageStatus = active ? 'active' : 'inactive';
  if (current.status === status) return true;
  await tenant.db.batch([
    sql(
      `UPDATE quality_stages SET status = $1
         WHERE organisation_id = $2 AND id = $3 AND status <> 'locked'`,
      status,
      tenant.organisationId,
      id
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: active ? 'quality_stage.activated' : 'quality_stage.deactivated',
      objectType: 'quality_stage',
      objectId: id,
      details: { code: current.code },
    }),
  ]);
  return true;
}
