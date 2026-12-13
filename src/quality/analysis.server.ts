import type { QualityLine } from '../contracts/contracts.js';
import { FieldInputError } from '../contracts/input-error.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getDelivery, getLot } from '../deliveries/deliveries.server.js';
import type { AnalysisBasis } from '../master-data/materials.js';
import { defaultQualityFromTypicalAnalysis } from '../master-data/materials.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  activeStageCode,
  analysisInput,
  certificateInput,
  inspectionLotInput,
  type ActiveQuality,
  type Analysis,
  type AnalysisLine,
  type Certificate,
  type InspectionLot,
} from './analysis.js';
import { contractualStageValues } from './contractual.js';
import { activeQualityStages, getQualityStage } from './stages.server.js';

/** A delivery, lot, stage or analysis in the input is not this organisation's or does not fit together. */
export class QualityInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'QualityInputError';
  }
}

/** The code of the quality stage that the contract's Contractual analysis stands for. */
const CONTRACTUAL_STAGE = 'CA';

const num = (column: string, alias: string) => `trim_scale(${column})::text AS "${alias}"`;

const inspectionSelect = `i.id, i.contract_id AS "contractId", i.delivery_id AS "deliveryId",
  d.number AS "deliveryNumber", i.lot_id AS "lotId", l.number AS "lotNumber", i.number, i.inspector,
  i.inspection_date AS "inspectionDate", i.external_number AS "externalNumber", i.system_date AS "systemDate", i.posting_date AS "postingDate"`;
const inspectionFrom = `inspection_lots i JOIN deliveries d ON d.id = i.delivery_id
  LEFT JOIN lots l ON l.id = i.lot_id`;

export async function listInspectionLots(
  tenant: Tenant,
  filter: { contractId?: string; deliveryId?: string } = {}
): Promise<InspectionLot[]> {
  return tenant.db.query<InspectionLot>(
    `SELECT ${inspectionSelect} FROM ${inspectionFrom}
      WHERE i.organisation_id = $1 AND ($2::text IS NULL OR i.contract_id = $2)
        AND ($3::text IS NULL OR i.delivery_id = $3)
      ORDER BY i.number`,
    [tenant.organisationId, filter.contractId ?? null, filter.deliveryId ?? null]
  );
}

export async function getInspectionLot(tenant: Tenant, id: string): Promise<InspectionLot | null> {
  return tenant.db.first<InspectionLot>(
    `SELECT ${inspectionSelect} FROM ${inspectionFrom} WHERE i.organisation_id = $1 AND i.id = $2`,
    [tenant.organisationId, id]
  );
}

/** Create an inspection lot of a delivery (of one of its lots, or of the whole delivery). */
export async function createInspectionLot(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = inspectionLotInput.parse(rawInput);
  const delivery = await getDelivery(tenant, input.deliveryId);
  if (!delivery) throw new QualityInputError('deliveryId', 'Choose one of your deliveries');
  if (input.lotId) {
    const lot = await getLot(tenant, input.lotId);
    if (!lot || lot.deliveryId !== delivery.id) {
      throw new QualityInputError('lotId', 'Choose a lot of this delivery');
    }
  }
  const id = newId('insp');
  await tenant.db.batch([
    sql(
      `INSERT INTO inspection_lots (id, organisation_id, contract_id, delivery_id, lot_id, number, inspector,
                                    inspection_date, posting_date, created_by, external_number)
       SELECT $1, $2, $3, $4, $5, 'IL' || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0'),
              $6, $7, $8, $9, $10
         FROM inspection_lots WHERE organisation_id = $2`,
      id,
      tenant.organisationId,
      delivery.contractId,
      delivery.id,
      input.lotId,
      input.inspector,
      input.inspectionDate,
      postingDate,
      tenant.userId,
      input.externalNumber
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'inspection_lot.created',
      objectType: 'inspection_lot',
      objectId: id,
      details: { deliveryId: delivery.id },
    }),
  ]);
  return id;
}

type AnalysisRow = Omit<Analysis, 'elements'>;

async function withElements(tenant: Tenant, rows: AnalysisRow[]): Promise<Analysis[]> {
  if (rows.length === 0) return [];
  const elements = await tenant.db.query<AnalysisLine & { analysisId: string }>(
    `SELECT analysis_id AS "analysisId", element, ${num('percentage', 'percentage')}, basis
       FROM analysis_elements WHERE organisation_id = $1 AND analysis_id = ANY($2::text[])
      ORDER BY analysis_id, sort_order`,
    [tenant.organisationId, rows.map((r) => r.id)]
  );
  return rows.map((row) => ({
    ...row,
    elements: elements
      .filter((e) => e.analysisId === row.id)
      .map(({ analysisId: _analysisId, ...line }) => line),
  }));
}

const analysisSelect = `a.id, a.contract_id AS "contractId", a.lot_id AS "lotId", l.number AS "lotNumber",
  a.stage_id AS "stageId", s.code AS "stageCode", s.name AS "stageName",
  a.inspection_lot_id AS "inspectionLotId", a.analysis_date AS "analysisDate",
  a.system_date AS "systemDate", a.posting_date AS "postingDate"`;
const analysisFrom = `analyses a JOIN lots l ON l.id = a.lot_id JOIN quality_stages s ON s.id = a.stage_id`;

/** Analyses with every element, by lot and stage order; narrowed to a lot or a contract. */
export async function listAnalyses(
  tenant: Tenant,
  filter: { lotId?: string; contractId?: string } = {}
): Promise<Analysis[]> {
  const rows = await tenant.db.query<AnalysisRow>(
    `SELECT ${analysisSelect} FROM ${analysisFrom}
      WHERE a.organisation_id = $1 AND ($2::text IS NULL OR a.lot_id = $2)
        AND ($3::text IS NULL OR a.contract_id = $3)
      ORDER BY l.number, s.sort_order, s.code`,
    [tenant.organisationId, filter.lotId ?? null, filter.contractId ?? null]
  );
  return withElements(tenant, rows);
}

export async function getAnalysis(tenant: Tenant, id: string): Promise<Analysis | null> {
  const row = await tenant.db.first<AnalysisRow>(
    `SELECT ${analysisSelect} FROM ${analysisFrom} WHERE a.organisation_id = $1 AND a.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? ((await withElements(tenant, [row]))[0] ?? null) : null;
}

/** Create the analysis of a lot under one active quality stage (one per lot and stage). */
export async function createAnalysis(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = analysisInput.parse(rawInput);
  const lot = await getLot(tenant, input.lotId);
  if (!lot) throw new QualityInputError('lotId', 'Choose one of your lots');
  const stage = await getQualityStage(tenant, input.stageId);
  if (!stage) throw new QualityInputError('stageId', 'Choose one of your quality stages');
  if (stage.status !== 'active') {
    throw new QualityInputError('stageId', `Quality stage ${stage.code} is not active`);
  }
  if (input.inspectionLotId) {
    const inspection = await getInspectionLot(tenant, input.inspectionLotId);
    if (!inspection || inspection.deliveryId !== lot.deliveryId) {
      throw new QualityInputError('inspectionLotId', 'Choose an inspection lot of this delivery');
    }
    if (inspection.lotId && inspection.lotId !== lot.id) {
      throw new QualityInputError('inspectionLotId', 'This inspection lot is for another lot');
    }
  }
  const taken = await tenant.db.first(
    'SELECT id FROM analyses WHERE organisation_id = $1 AND lot_id = $2 AND stage_id = $3',
    [tenant.organisationId, lot.id, stage.id]
  );
  if (taken) {
    throw new QualityInputError(
      'stageId',
      `Lot ${lot.number} already has a ${stage.code} analysis`
    );
  }
  const id = newId('ana');
  const statements: Statement[] = [
    sql(
      `INSERT INTO analyses (id, organisation_id, contract_id, lot_id, stage_id, inspection_lot_id, analysis_date,
                             posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      id,
      tenant.organisationId,
      lot.contractId,
      lot.id,
      stage.id,
      input.inspectionLotId,
      input.analysisDate,
      postingDate,
      tenant.userId
    ),
  ];
  input.elements.forEach((e, n) =>
    statements.push(
      sql(
        `INSERT INTO analysis_elements (id, organisation_id, analysis_id, element, percentage, basis, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        newId('ael'),
        tenant.organisationId,
        id,
        e.element,
        e.percentage,
        e.basis,
        n
      ),
      provenanceStatement(tenant, {
        objectType: 'analysis',
        objectId: id,
        field: `pct:${e.element}`,
        value: e.percentage,
        trigger: 'quality',
        mode: 'manual',
      })
    )
  );
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'analysis.created',
      objectType: 'analysis',
      objectId: id,
      details: { lotId: lot.id, stage: stage.code },
    })
  );
  await tenant.db.batch(statements);
  await snapshotAfter(tenant, lot.contractId, {
    event: 'quality_update',
    objectType: 'analysis',
    objectId: id,
    eventDate: postingDate,
    detail: `${stage.code} lot ${lot.number}`,
  });
  return id;
}

/**
 * The quality of stage CA for a contract item: one value per element from its Contractual analysis
 * (the stated value, else the cautious bound: max for impurities and moisture, min for payable
 * metals), impurities included for the penalty estimates. Null when CA is not an active stage or the
 * item has no Contractual analysis. Two reads, whatever the number of elements.
 */
async function contractualQuality(
  tenant: Tenant,
  itemId: string,
  active: readonly { id: string; code: string; name: string }[]
): Promise<ActiveQuality | null> {
  const stage = active.find((s) => s.code === CONTRACTUAL_STAGE);
  if (!stage) return null;
  const [quality, payable] = await Promise.all([
    tenant.db.query<QualityLine>(
      `SELECT element, trim_scale(percentage)::text AS percentage, basis,
              trim_scale(min_pct)::text AS "minPct", trim_scale(max_pct)::text AS "maxPct",
              trim_scale(contractual_pct)::text AS "contractualPct"
         FROM contract_item_quality WHERE organisation_id = $1 AND item_id = $2 ORDER BY sort_order`,
      [tenant.organisationId, itemId]
    ),
    tenant.db.query<{ symbol: string }>(
      `SELECT DISTINCT m.symbol FROM contract_pricing_conditions c
         JOIN metals m ON m.organisation_id = c.organisation_id AND lower(m.name) = lower(c.metal)
        WHERE c.organisation_id = $1 AND c.item_id = $2`,
      [tenant.organisationId, itemId]
    ),
  ]);
  const values = contractualStageValues(quality, new Set(payable.map((p) => p.symbol)));
  const lines = values.flatMap((v) =>
    v.valuePct === null
      ? []
      : [{ element: v.element, percentage: v.valuePct, basis: v.basis as AnalysisBasis }]
  );
  if (lines.length === 0) return null;
  return {
    stage: { id: stage.id, code: stage.code, name: stage.name },
    source: 'contractual',
    analysisId: null,
    lines,
    contractual: values,
  };
}

/**
 * The quality a lot is valued on: the analysis of stage FA if there is one, else PA, else the
 * contract's Contractual analysis (CA), else TA (only active stages count). With no TA analysis
 * stored, the material's typical analysis stands in for TA.
 * Null when the lot is not this organisation's.
 */
export async function getActiveQuality(
  tenant: Tenant,
  lotId: string
): Promise<ActiveQuality | null> {
  const lot = await getLot(tenant, lotId);
  if (!lot) return null;
  const active = await activeQualityStages(tenant);
  const analyses = (await listAnalyses(tenant, { lotId })).filter((a) =>
    active.some((s) => s.id === a.stageId)
  );
  const code = activeStageCode(analyses.map((a) => a.stageCode));
  const chosen = analyses.find((a) => a.stageCode === code);
  if (chosen) {
    return {
      stage: { id: chosen.stageId, code: chosen.stageCode, name: chosen.stageName },
      source: 'analysis',
      analysisId: chosen.id,
      lines: chosen.elements,
    };
  }
  const item = await tenant.db.first<{ itemId: string; materialId: string }>(
    `SELECT i.id AS "itemId", i.material_id AS "materialId"
       FROM deliveries d JOIN call_offs o ON o.id = d.call_off_id JOIN contract_items i ON i.id = o.item_id
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, lot.deliveryId]
  );
  // Stage CA: the contract item's own Contractual analysis, before the material's typical analysis.
  const contractual = item ? await contractualQuality(tenant, item.itemId, active) : null;
  if (contractual) return contractual;
  const typical = item
    ? await defaultQualityFromTypicalAnalysis(tenant, item.materialId)
    : null;
  if (typical?.stage && typical.lines.length > 0) {
    return { stage: typical.stage, source: 'typical', analysisId: null, lines: typical.lines };
  }
  return { stage: null, source: 'none', analysisId: null, lines: [] };
}

const certificateSelect = `c.id, c.contract_id AS "contractId", c.inspection_lot_id AS "inspectionLotId",
  i.number AS "inspectionLotNumber", c.lot_id AS "lotId", l.number AS "lotNumber",
  c.analysis_id AS "analysisId", c.number, c.kind, c.issuer, c.issued_date AS "issuedDate",
  c.external_number AS "externalNumber", c.system_date AS "systemDate", c.posting_date AS "postingDate"`;
const certificateFrom = `certificates c JOIN inspection_lots i ON i.id = c.inspection_lot_id JOIN lots l ON l.id = c.lot_id`;

export async function listCertificates(
  tenant: Tenant,
  filter: { contractId?: string; lotId?: string; inspectionLotId?: string } = {}
): Promise<Certificate[]> {
  return tenant.db.query<Certificate>(
    `SELECT ${certificateSelect} FROM ${certificateFrom}
      WHERE c.organisation_id = $1 AND ($2::text IS NULL OR c.contract_id = $2)
        AND ($3::text IS NULL OR c.lot_id = $3) AND ($4::text IS NULL OR c.inspection_lot_id = $4)
      ORDER BY c.number`,
    [
      tenant.organisationId,
      filter.contractId ?? null,
      filter.lotId ?? null,
      filter.inspectionLotId ?? null,
    ]
  );
}

export async function getCertificate(tenant: Tenant, id: string): Promise<Certificate | null> {
  return tenant.db.first<Certificate>(
    `SELECT ${certificateSelect} FROM ${certificateFrom} WHERE c.organisation_id = $1 AND c.id = $2`,
    [tenant.organisationId, id]
  );
}

/** Create a certificate for a lot under an inspection lot of the same delivery. */
export async function createCertificate(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = certificateInput.parse(rawInput);
  const inspection = await getInspectionLot(tenant, input.inspectionLotId);
  if (!inspection) {
    throw new QualityInputError('inspectionLotId', 'Choose one of your inspection lots');
  }
  const lot = await getLot(tenant, input.lotId);
  if (!lot || lot.deliveryId !== inspection.deliveryId) {
    throw new QualityInputError('lotId', 'Choose a lot of the inspected delivery');
  }
  if (inspection.lotId && inspection.lotId !== lot.id) {
    throw new QualityInputError('lotId', 'This inspection lot is for another lot');
  }
  if (input.analysisId) {
    const analysis = await getAnalysis(tenant, input.analysisId);
    if (!analysis || analysis.lotId !== lot.id) {
      throw new QualityInputError('analysisId', 'Choose an analysis of this lot');
    }
  }
  const id = newId('cert');
  await tenant.db.batch([
    sql(
      `INSERT INTO certificates (id, organisation_id, contract_id, inspection_lot_id, lot_id, analysis_id, number,
                                 kind, issuer, issued_date, posting_date, created_by, external_number)
       SELECT $1, $2, $3, $4, $5, $6, 'CE' || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0'),
              $7, $8, $9, $10, $11, $12
         FROM certificates WHERE organisation_id = $2`,
      id,
      tenant.organisationId,
      lot.contractId,
      inspection.id,
      lot.id,
      input.analysisId,
      input.kind,
      input.issuer,
      input.issuedDate,
      postingDate,
      tenant.userId,
      input.externalNumber
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'certificate.created',
      objectType: 'certificate',
      objectId: id,
      details: { lotId: lot.id, inspectionLotId: inspection.id },
    }),
  ]);
  return id;
}
