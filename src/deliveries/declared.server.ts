/**
 * Declared figures of a delivery on the server: how they are read with the delivery (one query, no extra
 * subrequest) and the statements that store them in the delivery's own batch, with provenance. The
 * moisture and assays are one analysis of the delivery (`delivery_analyses`, one per delivery, under a
 * quality stage, PA by default) because F9 analyses belong to a lot. Never creates a lot.
 */
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { activeQualityStages } from '../quality/stages.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { units, type Unit, type UnitSettings } from '../units/units.js';
import { FieldInputError } from '../contracts/input-error.js';
import {
  DECLARED_DEFAULT_STAGE,
  MOISTURE,
  NO_DECLARED_FIGURES,
  calculateDeclared,
  type DeclaredFigures,
  type DeclaredSource,
  type ParsedDeclaredInput,
} from './declared.js';

const num = (column: string) => `trim_scale(${column})::text`;

/**
 * Columns of the delivery select (alias `d`): the declared weight and its analysis as JSON, each element
 * with the unit of its price reference on the contract (the final pricing line of that metal).
 */
export const declaredSelect = `${num('d.declared_quantity')} AS "declaredQuantity",
  d.declared_unit AS "declaredUnit", d.declared_source AS "declaredSource",
  ${num('d.declared_nww_kg')} AS "declaredNwwKg", ${num('d.declared_ndw_kg')} AS "declaredNdwKg",
  (SELECT json_build_object('stageId', s.id, 'stageCode', s.code, 'stageName', s.name,
     'elements', COALESCE((SELECT json_agg(json_build_object(
         'element', e.element, 'percentage', ${num('e.percentage')}, 'kg', ${num('e.kg')},
         'unit', (SELECT r.price_unit FROM pricing_lines pl
                    JOIN metal_references r ON r.id = pl.metal_reference_id
                                           AND r.organisation_id = pl.organisation_id
                    JOIN metals m ON m.organisation_id = pl.organisation_id
                                 AND lower(m.name) = lower(pl.metal)
                   WHERE pl.organisation_id = d.organisation_id AND pl.contract_id = d.contract_id
                     AND pl.kind = 'final' AND lower(m.symbol) = lower(e.element)
                   ORDER BY pl.id LIMIT 1)) ORDER BY e.sort_order)
       FROM delivery_analysis_elements e
      WHERE e.organisation_id = da.organisation_id AND e.analysis_id = da.id), '[]'::json))
     FROM delivery_analyses da JOIN quality_stages s ON s.id = da.stage_id
    WHERE da.organisation_id = d.organisation_id AND da.delivery_id = d.id) AS "declaredAnalysis"`;

interface AnalysisJson {
  stageId: string;
  stageCode: string;
  stageName: string;
  elements: { element: string; percentage: string; kg: string | null; unit: string | null }[];
}

export interface DeclaredColumns {
  declaredQuantity: string | null;
  declaredUnit: Unit | null;
  declaredSource: DeclaredSource | null;
  declaredNwwKg: string | null;
  declaredNdwKg: string | null;
  declaredAnalysis: AnalysisJson | string | null;
}

const isUnit = (u: string | null): u is Unit => units.some((x) => x === u);

/** A delivery row with its declared columns turned into `declared` (every unknown figure null). */
export function withDeclared<T extends DeclaredColumns>(
  row: T
): Omit<T, keyof DeclaredColumns> & { declared: DeclaredFigures } {
  const {
    declaredQuantity,
    declaredUnit,
    declaredSource,
    declaredNwwKg,
    declaredNdwKg,
    declaredAnalysis,
    ...rest
  } = row;
  const analysis: AnalysisJson | null =
    typeof declaredAnalysis === 'string'
      ? (JSON.parse(declaredAnalysis) as AnalysisJson)
      : declaredAnalysis;
  const elements = analysis?.elements ?? [];
  const h2oPct = elements.find((e) => e.element === MOISTURE)?.percentage ?? null;
  const metals = elements.filter((e) => e.element !== MOISTURE);
  const displayUnits = Object.fromEntries(
    metals.flatMap((e) => (isUnit(e.unit) ? [[e.element, e.unit]] : []))
  );
  const calculated = calculateDeclared(
    {
      quantity: declaredQuantity,
      unit: declaredUnit,
      h2oPct,
      assays: metals.map((e) => ({ element: e.element, percentage: e.percentage })),
    },
    displayUnits
  );
  const declared: DeclaredFigures = {
    ...NO_DECLARED_FIGURES,
    ...calculated,
    quantity: declaredQuantity,
    unit: declaredUnit,
    source: declaredSource,
    h2oPct,
    stage: analysis
      ? { id: analysis.stageId, code: analysis.stageCode, name: analysis.stageName }
      : null,
    // What was stored (worked out with the organisation's own units when it was written).
    nwwKg: declaredNwwKg,
    ndwKg: declaredNdwKg,
    assays: calculated.assays.map((a) => ({
      ...a,
      kg: metals.find((m) => m.element === a.element)?.kg ?? null,
    })),
  };
  return { ...rest, declared };
}

/** A declared field is not right (unknown stage, ...): a 400 on that field. */
export class DeclaredInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'DeclaredInputError';
  }
}

/** The quality stage of the declared analysis: the chosen active stage, else PA. Null when nothing is assayed. */
async function stageFor(tenant: Tenant, input: ParsedDeclaredInput) {
  const assayed = input.declaredH2oPct != null || input.declaredAssays.length > 0;
  if (!assayed) {
    if (input.declaredStageId) {
      throw new DeclaredInputError(
        'declaredStageId',
        'Enter the declared H2O % or an assay for this quality stage'
      );
    }
    return null;
  }
  const active = await activeQualityStages(tenant);
  const stage = input.declaredStageId
    ? active.find((s) => s.id === input.declaredStageId)
    : active.find((s) => s.code === DECLARED_DEFAULT_STAGE);
  if (!stage) {
    throw new DeclaredInputError(
      'declaredStageId',
      input.declaredStageId
        ? 'Choose one of your active quality stages'
        : `Choose a quality stage (${DECLARED_DEFAULT_STAGE} is not active)`
    );
  }
  return stage;
}

/** Whether the input declares anything at all. */
export function declaresAnything(input: ParsedDeclaredInput): boolean {
  return (
    input.declaredQuantity != null ||
    input.declaredSource != null ||
    input.declaredH2oPct != null ||
    input.declaredAssays.length > 0
  );
}

/**
 * The statements that store a delivery's declared figures (replacing what it had): the weight, unit and
 * source on the delivery, NWW / NDW in kg, the analysis with its elements and contained kg, and the
 * provenance of every figure. The kg figures use the organisation's units and rounding (as lots).
 */
export async function declaredStatements(
  tenant: Tenant,
  delivery: { id: string; contractId: string },
  input: ParsedDeclaredInput,
  postingDate: string,
  settings: UnitSettings
): Promise<Statement[]> {
  const stage = await stageFor(tenant, input);
  const quantity = input.declaredQuantity ?? null;
  const unit = input.declaredUnit ?? null;
  const h2oPct = input.declaredH2oPct ?? null;
  const f = calculateDeclared(
    { quantity, unit, h2oPct, assays: input.declaredAssays },
    {},
    settings
  );
  const org = tenant.organisationId;
  const statements: Statement[] = [
    sql(
      `UPDATE deliveries SET declared_quantity = $3, declared_unit = $4, declared_source = $5,
              declared_nww_kg = $6, declared_ndw_kg = $7
        WHERE organisation_id = $1 AND id = $2`,
      org,
      delivery.id,
      quantity,
      unit,
      input.declaredSource ?? null,
      f.nwwKg,
      f.ndwKg
    ),
    sql(
      'DELETE FROM delivery_analyses WHERE organisation_id = $1 AND delivery_id = $2',
      org,
      delivery.id
    ),
  ];
  const prov = (
    field: string,
    value: string,
    extra: Partial<Parameters<typeof provenanceStatement>[1]> = {}
  ) =>
    provenanceStatement(tenant, {
      objectType: 'delivery',
      objectId: delivery.id,
      field,
      value,
      trigger: 'quantity',
      mode: 'manual',
      ...extra,
    });
  if (quantity && unit && f.nwwKg) {
    statements.push(
      prov('declared:nwwKg', f.nwwKg, {
        inputs: [
          { name: 'declared wet weight', value: `${quantity} ${unit}` },
          ...(input.declaredSource ? [{ name: 'source', value: input.declaredSource }] : []),
        ],
        formula: unit === 'kg' ? 'declared wet weight' : 'declared wet weight converted to kg',
      })
    );
  }
  if (f.ndwKg && f.nwwKg && h2oPct !== null) {
    statements.push(
      prov('declared:ndwKg', f.ndwKg, {
        mode: 'automatic',
        formula: 'WMT × (100 − H2O %) / 100',
        inputs: [
          { name: 'WMT', value: f.nwwKg, source: 'kg' },
          { name: 'H2O %', value: h2oPct },
        ],
      })
    );
  }
  if (stage) {
    const analysisId = newId('dan');
    statements.push(
      sql(
        `INSERT INTO delivery_analyses (id, organisation_id, contract_id, delivery_id, stage_id, posting_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        analysisId,
        org,
        delivery.contractId,
        delivery.id,
        stage.id,
        postingDate,
        tenant.userId
      )
    );
    const rows = [
      ...(h2oPct !== null
        ? [{ element: MOISTURE, percentage: h2oPct, basis: 'NWW', kg: null as string | null }]
        : []),
      ...f.assays.map((a) => ({
        element: a.element,
        percentage: a.percentage,
        basis: 'NDW',
        kg: a.kg,
      })),
    ];
    rows.forEach((r, n) => {
      statements.push(
        sql(
          `INSERT INTO delivery_analysis_elements (id, organisation_id, analysis_id, element, percentage, basis, kg, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          newId('dae'),
          org,
          analysisId,
          r.element,
          r.percentage,
          r.basis,
          r.kg,
          n
        ),
        prov(`declared:pct:${r.element}`, r.percentage, { trigger: 'quality' })
      );
      if (r.kg !== null && f.ndwKg) {
        statements.push(
          prov(`declared:kg:${r.element}`, r.kg, {
            trigger: 'quality',
            mode: 'automatic',
            formula: `DMT × ${r.element} % / 100`,
            inputs: [
              { name: 'DMT', value: f.ndwKg, source: 'kg' },
              { name: `${r.element} %`, value: r.percentage },
            ],
          })
        );
      }
    });
  }
  return statements;
}

/** The audit row of a change of the declared figures. */
export function declaredAudit(
  tenant: Tenant,
  deliveryId: string,
  input: ParsedDeclaredInput,
  previous: DeclaredFigures | null
): Statement {
  return auditStatement({
    organisationId: tenant.organisationId,
    userId: tenant.userId,
    action: 'delivery.declared_changed',
    objectType: 'delivery',
    objectId: deliveryId,
    details: {
      declared: {
        quantity: input.declaredQuantity ?? null,
        unit: input.declaredUnit ?? null,
        source: input.declaredSource ?? null,
        h2oPct: input.declaredH2oPct ?? null,
        assays: input.declaredAssays,
      },
      previous: previous
        ? {
            quantity: previous.quantity,
            unit: previous.unit,
            source: previous.source,
            h2oPct: previous.h2oPct,
            assays: previous.assays.map((a) => ({ element: a.element, percentage: a.percentage })),
          }
        : null,
    },
  });
}
