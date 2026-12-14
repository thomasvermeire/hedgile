import { FieldInputError } from '../contracts/input-error.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getContractSummary } from '../contracts/contracts.server.js';
import { hedgeContract } from '../hedging/contract-sync.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import { penaltiesAfter } from '../contracts/penalty-engine.server.js';
import type { RejectionDecision } from '../contracts/rejection.js';
import { rejectionDecisionJson } from '../contracts/rejection-sql.server.js';
import { getStorageLocation } from '../master-data/plants.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  add,
  amount,
  calculate,
  roundQuantity,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal.js';
import { getUnitSettings } from '../units/settings.server.js';
import { convertWith } from '../units/units.js';
import type { Direction, QualityLine, QuantityBasis } from '../contracts/contracts.js';
import { conversionProblem, sameBasis, type BasisChoice } from './call-off-basis.js';
import { declaredInput, outturn, type OutturnRow } from './declared.js';
import {
  declaredAudit,
  declaredSelect,
  declaredStatements,
  declaresAnything,
  withDeclared,
  type DeclaredColumns,
} from './declared.server.js';
import {
  NO_SHIPMENT_REFERENCES,
  SHIPMENT_REFERENCE_FIELDS,
  referencesOf,
  shipmentReferencesInput,
  type ShipmentReferences,
} from './references.js';
import {
  callOffInput,
  deliveryInput,
  lotInput,
  type AssayStatus,
  type CallOff,
  type ParsedLotInput,
  type Delivery,
  type Lot,
  type LotElement,
  type Totals,
} from './deliveries.js';

/** A contract, call-off, delivery, item or location in the input is not this organisation's (or is closed). */
export class DeliveryInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'DeliveryInputError';
  }
}

const num = (column: string, alias: string) => `trim_scale(${column})::text AS "${alias}"`;

interface Filter {
  contractId?: string;
  direction?: Direction;
}

const callOffSelect = `o.id, o.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  o.item_id AS "itemId", o.number, ${num('o.quantity', 'quantity')}, o.unit,
  o.quantity_basis AS "quantityBasis", o.quantity_basis_element AS "quantityBasisElement",
  o.call_off_date AS "callOffDate", o.automatic,
  trim_scale(i.tolerance_pct)::text AS "tolerancePct", i.tolerance_option_holder AS "toleranceOption",
  (o.automatic AND (o.quantity <> i.quantity OR o.unit <> i.unit
     OR o.quantity_basis IS DISTINCT FROM i.quantity_basis
     OR o.quantity_basis_element IS DISTINCT FROM i.quantity_basis_element)) AS "changeFlagged",
  o.system_date AS "systemDate", o.posting_date AS "postingDate"`;

export async function listCallOffs(tenant: Tenant, filter: Filter = {}): Promise<CallOff[]> {
  return tenant.db.query<CallOff>(
    `SELECT ${callOffSelect} FROM call_offs o JOIN contracts c ON c.id = o.contract_id
             JOIN contract_items i ON i.id = o.item_id
      WHERE o.organisation_id = $1 AND ($2::text IS NULL OR o.contract_id = $2)
        AND ($3::text IS NULL OR c.direction = $3)
      ORDER BY c.number, o.number`,
    [tenant.organisationId, filter.contractId ?? null, filter.direction ?? null]
  );
}

export async function getCallOff(tenant: Tenant, id: string): Promise<CallOff | null> {
  return tenant.db.first<CallOff>(
    `SELECT ${callOffSelect} FROM call_offs o JOIN contracts c ON c.id = o.contract_id
             JOIN contract_items i ON i.id = o.item_id
      WHERE o.organisation_id = $1 AND o.id = $2`,
    [tenant.organisationId, id]
  );
}

const deliverySelect = `d.id, d.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  d.call_off_id AS "callOffId", o.number AS "callOffNumber", d.number, d.delivery_date AS "deliveryDate",
  d.container_type AS "containerType", d.system_date AS "systemDate", d.posting_date AS "postingDate",
  ${referencesSelect('d')}, ${declaredSelect}`;

/** The shipment reference columns of a delivery (table alias given), as `ref<Field>` aliases. */
export function referencesSelect(alias: string): string {
  return `${alias}.bl_number AS "refBlNumber", ${alias}.bl_date AS "refBlDate",
  ${alias}.vessel AS "refVessel", ${alias}.shipment_number AS "refShipmentNumber",
  ${alias}.place_of_loading AS "refPlaceOfLoading"`;
}

export interface ReferenceColumns {
  refBlNumber: string | null;
  refBlDate: string | null;
  refVessel: string | null;
  refShipmentNumber: string | null;
  refPlaceOfLoading: string | null;
}

/** A row with its reference columns turned into `references` (every unknown one null). */
export function withReferences<T extends ReferenceColumns>(
  row: T
): Omit<T, keyof ReferenceColumns> & { references: ShipmentReferences } {
  const { refBlNumber, refBlDate, refVessel, refShipmentNumber, refPlaceOfLoading, ...rest } = row;
  return {
    ...rest,
    references: {
      ...NO_SHIPMENT_REFERENCES,
      blNumber: refBlNumber ?? null,
      blDate: refBlDate ?? null,
      vessel: refVessel ?? null,
      shipmentNumber: refShipmentNumber ?? null,
      placeOfLoading: refPlaceOfLoading ?? null,
    },
  };
}

type DeliveryRow = Omit<Delivery, 'declared' | 'references'> & DeclaredColumns & ReferenceColumns;

const deliveryOf = (row: DeliveryRow): Delivery => withReferences(withDeclared(row));

export async function listDeliveries(
  tenant: Tenant,
  filter: Filter & { callOffId?: string } = {}
): Promise<Delivery[]> {
  const rows = await tenant.db.query<DeliveryRow>(
    `SELECT ${deliverySelect} FROM deliveries d
       JOIN contracts c ON c.id = d.contract_id JOIN call_offs o ON o.id = d.call_off_id
      WHERE d.organisation_id = $1 AND ($2::text IS NULL OR d.contract_id = $2)
        AND ($3::text IS NULL OR c.direction = $3) AND ($4::text IS NULL OR d.call_off_id = $4)
      ORDER BY c.number, d.number`,
    [
      tenant.organisationId,
      filter.contractId ?? null,
      filter.direction ?? null,
      filter.callOffId ?? null,
    ]
  );
  return rows.map(deliveryOf);
}

export async function getDelivery(tenant: Tenant, id: string): Promise<Delivery | null> {
  const row = await tenant.db.first<DeliveryRow>(
    `SELECT ${deliverySelect} FROM deliveries d
       JOIN contracts c ON c.id = d.contract_id JOIN call_offs o ON o.id = d.call_off_id
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? deliveryOf(row) : null;
}

function assayStatusOf(codes: string[]): AssayStatus {
  if (codes.includes('FA')) return 'final';
  if (codes.includes('PA')) return 'provisional';
  return 'awaiting';
}

type LotRow = Omit<Lot, 'elements' | 'assayStatus' | 'rejection'> & { rejection: unknown };

/** The decision JSON comes back parsed or as text, depending on the driver. */
const decisionOf = (value: unknown): RejectionDecision | null =>
  value === null || value === undefined
    ? null
    : ((typeof value === 'string' ? JSON.parse(value) : value) as RejectionDecision);

const lotSelect = `l.id, l.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  l.delivery_id AS "deliveryId", d.number AS "deliveryNumber", l.number, ${num('l.nww_kg', 'nwwKg')},
  ${num('l.h2o_pct', 'h2oPct')}, ${num('l.ndw_kg', 'ndwKg')}, l.ndw_overridden AS "ndwOverridden",
  l.storage_location_id AS "storageLocationId",
  l.delivery_date AS "deliveryDate", l.system_date AS "systemDate", l.posting_date AS "postingDate",
  ${rejectionDecisionJson('l')} AS rejection`;

async function withElements(tenant: Tenant, rows: LotRow[]): Promise<Lot[]> {
  if (rows.length === 0) return [];
  const elements = await tenant.db.query<LotElement & { lotId: string }>(
    `SELECT lot_id AS "lotId", element, ${num('percentage', 'percentage')}, ${num('kg', 'kg')}
       FROM lot_elements WHERE organisation_id = $1 AND lot_id = ANY($2::text[]) ORDER BY lot_id, sort_order`,
    [tenant.organisationId, rows.map((r) => r.id)]
  );
  // Only active quality stages count, as for the active quality of a lot.
  const stages = await tenant.db.query<{ lotId: string; code: string }>(
    `SELECT a.lot_id AS "lotId", s.code
       FROM analyses a JOIN quality_stages s ON s.id = a.stage_id
      WHERE a.organisation_id = $1 AND s.status = 'active' AND a.lot_id = ANY($2::text[])`,
    [tenant.organisationId, rows.map((r) => r.id)]
  );
  return rows.map((row) => ({
    ...row,
    rejection: decisionOf(row.rejection),
    elements: elements
      .filter((e) => e.lotId === row.id)
      .map(({ lotId: _lotId, ...element }) => element),
    assayStatus: assayStatusOf(stages.filter((s) => s.lotId === row.id).map((s) => s.code)),
  }));
}

/** Lots with weights and metal content; narrowed to a contract, a delivery or a direction. */
export async function listLots(
  tenant: Tenant,
  filter: Filter & { deliveryId?: string } = {}
): Promise<Lot[]> {
  const rows = await tenant.db.query<LotRow>(
    `SELECT ${lotSelect} FROM lots l
       JOIN contracts c ON c.id = l.contract_id JOIN deliveries d ON d.id = l.delivery_id
      WHERE l.organisation_id = $1 AND ($2::text IS NULL OR l.contract_id = $2)
        AND ($3::text IS NULL OR c.direction = $3) AND ($4::text IS NULL OR l.delivery_id = $4)
      ORDER BY c.number, l.number`,
    [
      tenant.organisationId,
      filter.contractId ?? null,
      filter.direction ?? null,
      filter.deliveryId ?? null,
    ]
  );
  return withElements(tenant, rows);
}

export async function getLot(tenant: Tenant, id: string): Promise<Lot | null> {
  const row = await tenant.db.first<LotRow>(
    `SELECT ${lotSelect} FROM lots l
       JOIN contracts c ON c.id = l.contract_id JOIN deliveries d ON d.id = l.delivery_id
      WHERE l.organisation_id = $1 AND l.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? ((await withElements(tenant, [row]))[0] ?? null) : null;
}

async function openContract(tenant: Tenant, contractId: string, field: string) {
  const contract = await getContractSummary(tenant, contractId);
  if (!contract) throw new DeliveryInputError(field, 'Choose one of your contracts');
  if (contract.status !== 'open') throw new DeliveryInputError(field, 'The contract is closed');
  return contract;
}

/** Create a call-off of one item of a contract. Returns its id. */
export async function createCallOff(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = callOffInput.parse(rawInput);
  const contract = await openContract(tenant, input.contractId, 'contractId');
  if (contract.contractType === 'spot') {
    const auto = await tenant.db.query<{ number: string }>(
      'SELECT number FROM call_offs WHERE organisation_id = $1 AND contract_id = $2 AND automatic ORDER BY number',
      [tenant.organisationId, contract.id]
    );
    throw new DeliveryInputError(
      'contractId',
      auto.length > 0
        ? `${contract.number} is a spot contract: Hedgile made its call-off automatically (${auto.map((a) => a.number).join(', ')}). Post the delivery under it.`
        : `${contract.number} is a spot contract: Hedgile makes its call-off itself when the contract is saved, so a call-off cannot be added by hand.`
    );
  }
  const item = await tenant.db.first<{
    id: string;
    quantityBasis: QuantityBasis | null;
    quantityBasisElement: string | null;
  }>(
    `SELECT id, quantity_basis AS "quantityBasis", quantity_basis_element AS "quantityBasisElement"
       FROM contract_items WHERE organisation_id = $1 AND contract_id = $2 AND id = $3`,
    [tenant.organisationId, contract.id, input.itemId]
  );
  if (!item) throw new DeliveryInputError('itemId', 'Choose an item of this contract');
  const itemBasis: BasisChoice = { basis: item.quantityBasis, element: item.quantityBasisElement };
  // No basis given: the item's. Another basis only when the item's quality can convert it.
  const basis: BasisChoice = input.quantityBasis
    ? { basis: input.quantityBasis, element: input.quantityBasisElement ?? null }
    : itemBasis;
  if (!sameBasis(basis, itemBasis)) {
    const quality = await tenant.db.query<QualityLine>(
      `SELECT element, trim_scale(percentage)::text AS percentage, basis
         FROM contract_item_quality WHERE organisation_id = $1 AND item_id = $2`,
      [tenant.organisationId, item.id]
    );
    const problem = conversionProblem(itemBasis, basis, quality);
    if (problem) {
      throw new DeliveryInputError(
        basis.basis === 'contained_metal' && !input.quantityBasisElement
          ? 'quantityBasisElement'
          : 'quantityBasis',
        problem
      );
    }
  }
  const id = newId('co');
  await tenant.db.batch([
    sql(
      `INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date,
                              posting_date, created_by, quantity_basis, quantity_basis_element)
       SELECT $1, $2, $3, $4, $5 || '/' || lpad((COUNT(*) + 1)::text, 2, '0'), $6, $7, $8, $9, $10, $11, $12
         FROM call_offs WHERE contract_id = $3`,
      id,
      tenant.organisationId,
      contract.id,
      item.id,
      contract.number,
      input.quantity,
      input.unit,
      input.callOffDate,
      postingDate,
      tenant.userId,
      basis.basis,
      basis.basis === 'contained_metal' ? basis.element : null
    ),
    provenanceStatement(tenant, {
      objectType: 'call_off',
      objectId: id,
      field: 'quantity',
      value: input.quantity,
      trigger: 'manual',
      mode: 'manual',
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'call_off.created',
      objectType: 'call_off',
      objectId: id,
      details: {
        contractId: contract.id,
        quantityBasis: basis.basis,
        quantityBasisElement: basis.element,
      },
    }),
  ]);
  return id;
}

/**
 * Create a delivery under a call-off (and so under its contract). Returns its id. With declared figures
 * (weight, moisture, assays) they are stored in the same batch and, while the delivery has no lots, its
 * declared contained metal counts in the contract's exposure (the hedging lines are synced). No lot is made.
 */
export async function createDelivery(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = deliveryInput.parse(rawInput);
  const callOff = await getCallOff(tenant, input.callOffId);
  if (!callOff) throw new DeliveryInputError('callOffId', 'Choose one of your call-offs');
  await openContract(tenant, callOff.contractId, 'callOffId');
  const id = newId('dlv');
  const declares = declaresAnything(input);
  const declared = declares
    ? [
        ...(await declaredStatements(
          tenant,
          { id, contractId: callOff.contractId },
          input,
          postingDate,
          await getUnitSettings(tenant)
        )),
        declaredAudit(tenant, id, input, null),
      ]
    : [];
  await tenant.db.batch([
    sql(
      `INSERT INTO deliveries (id, organisation_id, contract_id, call_off_id, number, delivery_date,
                               container_type, posting_date, created_by, bl_number, bl_date, vessel,
                               shipment_number, place_of_loading)
       SELECT $1, $2, $3, $4, $5 || '/' || (COUNT(*) + 1)::text, $6, $7, $8, $9, $10, $11, $12, $13, $14
         FROM deliveries WHERE call_off_id = $4`,
      id,
      tenant.organisationId,
      callOff.contractId,
      callOff.id,
      callOff.number,
      input.deliveryDate,
      input.containerType,
      postingDate,
      tenant.userId,
      ...referenceValues(referencesOf(input))
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'delivery.created',
      objectType: 'delivery',
      objectId: id,
      details: { callOffId: callOff.id, references: referencesOf(input) },
    }),
    ...declared,
  ]);
  if (declares) {
    await hedgeContract(tenant, callOff.contractId);
    await penaltiesAfter(tenant, callOff.contractId, 'declared figures');
  }
  return id;
}

/**
 * Replace what a delivery is declared with (weight, unit, source, H2O %, provisional assays and their
 * quality stage); a field left out becomes unknown (null). The contract's hedging lines are synced again:
 * a delivery without lots counts with its declared contained metal, once it has lots they replace it.
 */
export async function updateDeliveryDeclared(
  tenant: Tenant,
  deliveryId: string,
  rawInput: unknown,
  postingDate: string
): Promise<void> {
  const input = declaredInput.parse(rawInput);
  const delivery = await getDelivery(tenant, deliveryId);
  if (!delivery) throw new DeliveryInputError('deliveryId', 'Choose one of your deliveries');
  await openContract(tenant, delivery.contractId, 'deliveryId');
  await tenant.db.batch([
    ...(await declaredStatements(
      tenant,
      delivery,
      input,
      postingDate,
      await getUnitSettings(tenant)
    )),
    declaredAudit(tenant, delivery.id, input, delivery.declared),
  ]);
  await hedgeContract(tenant, delivery.contractId);
  await penaltiesAfter(tenant, delivery.contractId, `declared figures ${delivery.number}`);
}

/** The references in column order: bl_number, bl_date, vessel, shipment_number, place_of_loading. */
export function referenceValues(r: ShipmentReferences): (string | null)[] {
  return SHIPMENT_REFERENCE_FIELDS.map((f) => r[f]);
}

/**
 * Replace the shipment references of a delivery (B/L number and date, vessel or conveyance, shipment
 * number, place of loading); a field left out or empty becomes unknown (null). Audited with before and
 * after; nothing else (exposure, hedging) depends on them. Refused on a closed contract, like the
 * declared figures.
 */
export async function updateDeliveryReferences(
  tenant: Tenant,
  deliveryId: string,
  rawInput: unknown
): Promise<void> {
  const references = referencesOf(shipmentReferencesInput.parse(rawInput));
  const delivery = await getDelivery(tenant, deliveryId);
  if (!delivery) throw new DeliveryInputError('deliveryId', 'Choose one of your deliveries');
  await openContract(tenant, delivery.contractId, 'deliveryId');
  const changed = SHIPMENT_REFERENCE_FIELDS.filter((f) => references[f] !== delivery.references[f]);
  if (changed.length === 0) return;
  await tenant.db.batch([
    sql(
      `UPDATE deliveries SET bl_number = $3, bl_date = $4, vessel = $5, shipment_number = $6,
                             place_of_loading = $7
        WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      delivery.id,
      ...referenceValues(references)
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'delivery.references_changed',
      objectType: 'delivery',
      objectId: delivery.id,
      details: { changed, before: delivery.references, after: references },
    }),
  ]);
}

/** A delivery with what its lots add up to and, once it has lots, declared vs the lots (outturn). */
export async function getDeliveryOutturn(
  tenant: Tenant,
  delivery: Delivery
): Promise<{ totals: Totals; outturn: OutturnRow[] | null }> {
  const totals = await getDeliveryTotals(tenant, delivery.id);
  return { totals, outturn: outturn(delivery.declared, totals) };
}

/** The kg figures of a lot as the server stores them: exact decimals, rounded once at the end. */
interface LotFigures {
  nwwKg: string;
  ndwKg: string;
  /** NDW was typed in instead of calculated. */
  overridden: boolean;
  kg: (a: Amount) => string;
  elementKgs: { element: string; kg: string; percentage: string }[];
}

/**
 * NWW (converted to kg), NDW (given, or NWW x (1 - H2O % / 100)) and the kg of every element
 * (NDW x percentage / 100). All rounding happens once, at the end of each figure (the organisation's
 * quantity decimals, 5 by default). Shared by creating and updating a lot.
 */
async function lotFigures(tenant: Tenant, input: ParsedLotInput): Promise<LotFigures> {
  // The organisation's conversion factors and rounding rules, read now (never cached).
  const { table, rounding } = await getUnitSettings(tenant);
  const nww = convertWith(table, amount(input.nww), input.unit, 'kg');
  const given = input.ndw ? convertWith(table, amount(input.ndw), input.unit, 'kg') : null;
  const ndwExact =
    given ??
    calculate(
      ({ mul, div, sub }) => mul(nww, div(sub(amount('100'), amount(input.h2oPct)), amount('100'))),
      (a) => a
    );
  const kg = (a: Amount) =>
    toDecimalString(roundQuantity(a, rounding), rounding.quantityDecimals)
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
  const nwwKg = kg(nww);
  const ndwKg = kg(ndwExact);
  if (Number(ndwKg) > Number(nwwKg)) {
    throw new DeliveryInputError('ndw', 'The dry weight cannot exceed the wet weight');
  }
  if (Number(ndwKg) <= 0) throw new DeliveryInputError('ndw', 'The dry weight must be above 0');
  const elementKgs = input.elements.map((e) => ({
    element: e.element,
    percentage: e.percentage,
    kg: kg(
      calculate(
        ({ mul, div }) => mul(ndwExact, div(amount(e.percentage), amount('100'))),
        (a) => a
      )
    ),
  }));
  return { nwwKg, ndwKg, overridden: given !== null, kg, elementKgs };
}

/** Provenance of the figures of a lot (NWW, NDW, H2O %, every element), to go in the lot's own batch. */
function lotFigureProvenance(
  tenant: Tenant,
  id: string,
  input: ParsedLotInput,
  f: LotFigures
): Statement[] {
  return [
    provenanceStatement(tenant, {
      objectType: 'lot',
      objectId: id,
      field: 'nwwKg',
      value: f.nwwKg,
      trigger: 'quantity',
      mode: 'manual',
      ...(input.unit === 'kg'
        ? {}
        : {
            formula: 'NWW entered in the lot unit converted to kg',
            inputs: [{ name: 'NWW entered', value: `${input.nww} ${input.unit}` }],
          }),
    }),
    // An overridden NDW is a manual figure: its provenance says so instead of showing the formula.
    provenanceStatement(
      tenant,
      f.overridden
        ? {
            objectType: 'lot',
            objectId: id,
            field: 'ndwKg',
            value: f.ndwKg,
            trigger: 'manual',
            mode: 'manual',
          }
        : {
            objectType: 'lot',
            objectId: id,
            field: 'ndwKg',
            value: f.ndwKg,
            trigger: 'quantity',
            mode: 'automatic',
            formula: 'NWW × (100 − H2O %) / 100',
            inputs: [
              { name: 'NWW', value: f.nwwKg, source: 'kg' },
              { name: 'H2O %', value: input.h2oPct },
            ],
          }
    ),
    ...f.elementKgs.flatMap((e) => [
      provenanceStatement(tenant, {
        objectType: 'lot',
        objectId: id,
        field: `pct:${e.element}`,
        value: e.percentage,
        trigger: 'quality',
        mode: 'manual',
      }),
      provenanceStatement(tenant, {
        objectType: 'lot',
        objectId: id,
        field: `kg:${e.element}`,
        value: e.kg,
        trigger: 'quality',
        mode: 'automatic',
        formula: `NDW × ${e.element} % / 100`,
        inputs: [
          { name: 'NDW', value: f.ndwKg, source: 'kg' },
          { name: `${e.element} %`, value: e.percentage },
        ],
      }),
    ]),
    provenanceStatement(tenant, {
      objectType: 'lot',
      objectId: id,
      field: 'h2oPct',
      value: input.h2oPct,
      trigger: 'quality',
      mode: 'manual',
    }),
  ];
}

const elementInsert = (
  tenant: Tenant,
  lotId: string,
  e: { element: string; percentage: string; kg: string },
  sortOrder: number
) =>
  sql(
    `INSERT INTO lot_elements (id, organisation_id, lot_id, element, percentage, kg, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    newId('lel'),
    tenant.organisationId,
    lotId,
    e.element,
    e.percentage,
    e.kg,
    sortOrder
  );

/**
 * The roll-up figures of the delivery and of the contract after a lot is added (`before` = null) or
 * changed (`before` = its figures so far), each with what it was worked out from.
 */
async function rollUpProvenance(
  tenant: Tenant,
  delivery: Delivery,
  f: LotFigures,
  lotId: string,
  before: { nwwKg: string; ndwKg: string; elements: { element: string; kg: string }[] } | null
): Promise<Statement[]> {
  const statements: Statement[] = [];
  const rollUps: [string, string, Totals][] = [
    ['delivery', delivery.id, await getDeliveryTotals(tenant, delivery.id)],
    ['contract', delivery.contractId, await getContractTotals(tenant, delivery.contractId)],
  ];
  const symbols = [
    ...new Set([
      ...(before?.elements ?? []).map((e) => e.element),
      ...f.elementKgs.map((e) => e.element),
    ]),
  ];
  for (const [objectType, objectId, totals] of rollUps) {
    const figures: { field: string; previous: string; removed: string; added: string }[] = [
      { field: 'nwwKg', previous: totals.nwwKg, removed: before?.nwwKg ?? '0', added: f.nwwKg },
      { field: 'ndwKg', previous: totals.ndwKg, removed: before?.ndwKg ?? '0', added: f.ndwKg },
      ...symbols.map((element) => ({
        field: `kg:${element}`,
        previous: totals.elements.find((b) => b.element === element)?.kg ?? '0',
        removed: before?.elements.find((b) => b.element === element)?.kg ?? '0',
        added: f.elementKgs.find((b) => b.element === element)?.kg ?? '0',
      })),
    ];
    for (const { field, previous, removed, added } of figures) {
      statements.push(
        provenanceStatement(tenant, {
          objectType,
          objectId,
          field,
          value: f.kg(add(sub(amount(previous), amount(removed)), amount(added))),
          trigger: 'quantity',
          mode: 'automatic',
          formula: before ? 'previous total − lot before the change + lot' : 'previous total + lot',
          inputs: [
            { name: 'previous total', value: previous, source: 'kg' },
            ...(before ? [{ name: 'lot before the change', value: removed, source: 'kg' }] : []),
            { name: 'lot', value: added, source: `kg, lot ${lotId}` },
          ],
        })
      );
    }
  }
  return statements;
}

async function checkStorageLocation(tenant: Tenant, storageLocationId: string | null) {
  if (storageLocationId && !(await getStorageLocation(tenant, storageLocationId))) {
    throw new DeliveryInputError('storageLocationId', 'Choose one of your storage locations');
  }
}

/**
 * Create a lot under a delivery: NWW (converted to kg), H2O %, NDW (given, or NWW x (1 - H2O % / 100))
 * and the kg of every element (NDW x percentage / 100). All rounding happens once, at the end of each
 * figure (the organisation's quantity decimals, 5 by default). Provenance of NDW and every element kg is recorded in the same batch.
 */
export async function createLot(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = lotInput.parse(rawInput);
  const delivery = await getDelivery(tenant, input.deliveryId);
  if (!delivery) throw new DeliveryInputError('deliveryId', 'Choose one of your deliveries');
  await openContract(tenant, delivery.contractId, 'deliveryId');
  await checkStorageLocation(tenant, input.storageLocationId);
  const f = await lotFigures(tenant, input);

  const id = newId('lot');
  const statements: Statement[] = [
    sql(
      `INSERT INTO lots (id, organisation_id, contract_id, delivery_id, number, nww_kg, h2o_pct, ndw_kg,
                         ndw_overridden, storage_location_id, delivery_date, posting_date, created_by)
       SELECT $1, $2, $3, $4, $5 || '/' || lpad((COUNT(*) + 1)::text, 2, '0'), $6, $7, $8, $9, $10, $11, $12, $13
         FROM lots WHERE delivery_id = $4`,
      id,
      tenant.organisationId,
      delivery.contractId,
      delivery.id,
      delivery.number,
      f.nwwKg,
      input.h2oPct,
      f.ndwKg,
      f.overridden,
      input.storageLocationId,
      input.deliveryDate,
      postingDate,
      tenant.userId
    ),
    ...f.elementKgs.map((e, n) => elementInsert(tenant, id, e, n)),
    ...lotFigureProvenance(tenant, id, input, f),
    ...(await rollUpProvenance(tenant, delivery, f, id, null)),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'lot.created',
      objectType: 'lot',
      objectId: id,
      details: { deliveryId: delivery.id },
    }),
  ];
  await tenant.db.batch(statements);
  // The item's hedging lines are kept per lot from now on.
  await hedgeContract(tenant, delivery.contractId);
  await snapshotAfter(tenant, delivery.contractId, {
    event: 'goods_receipt',
    objectType: 'lot',
    objectId: id,
    eventDate: postingDate,
  });
  return id;
}

/**
 * Change a lot: weights, H2O %, NDW (calculated, or overridden), storage location, delivery date and
 * metal content, with the same calculation and provenance as `createLot`. The delivery (and so the
 * lot number and contract) and the posting date do not change. Refused when the contract is closed
 * or the lot is part of a strategic build-up (its kg were booked from the lot as it was). The
 * contract's hedging lines are synced again (a KNOWN line is reversed by the sync, never edited)
 * and a value snapshot is recorded, like a new lot.
 */
export async function updateLot(tenant: Tenant, lotId: string, rawInput: unknown): Promise<void> {
  const input = lotInput.parse(rawInput);
  const lot = await getLot(tenant, lotId);
  if (!lot) throw new DeliveryInputError('lotId', 'Choose one of your lots');
  if (input.deliveryId !== lot.deliveryId) {
    throw new DeliveryInputError('deliveryId', 'The delivery of a lot cannot be changed');
  }
  const delivery = await getDelivery(tenant, lot.deliveryId);
  if (!delivery) throw new DeliveryInputError('deliveryId', 'Choose one of your deliveries');
  await openContract(tenant, delivery.contractId, 'deliveryId');
  await checkStorageLocation(tenant, input.storageLocationId);
  const built = await tenant.db.first(
    'SELECT id FROM strategic_build_lots WHERE organisation_id = $1 AND lot_id = $2 LIMIT 1',
    [tenant.organisationId, lot.id]
  );
  if (built) {
    throw new DeliveryInputError(
      'nww',
      'This lot is in a strategic build-up and cannot be changed'
    );
  }
  const f = await lotFigures(tenant, input);
  const statements: Statement[] = [
    sql(
      `UPDATE lots SET nww_kg = $3, h2o_pct = $4, ndw_kg = $5, ndw_overridden = $6,
                       storage_location_id = $7, delivery_date = $8
        WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      lot.id,
      f.nwwKg,
      input.h2oPct,
      f.ndwKg,
      f.overridden,
      input.storageLocationId,
      input.deliveryDate
    ),
    sql(
      'DELETE FROM lot_elements WHERE organisation_id = $1 AND lot_id = $2',
      tenant.organisationId,
      lot.id
    ),
    ...f.elementKgs.map((e, n) => elementInsert(tenant, lot.id, e, n)),
    ...lotFigureProvenance(tenant, lot.id, input, f),
    ...(await rollUpProvenance(tenant, delivery, f, lot.id, {
      nwwKg: lot.nwwKg,
      ndwKg: lot.ndwKg,
      elements: lot.elements,
    })),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'lot.updated',
      objectType: 'lot',
      objectId: lot.id,
      details: {
        deliveryId: delivery.id,
        previous: {
          nwwKg: lot.nwwKg,
          h2oPct: lot.h2oPct,
          ndwKg: lot.ndwKg,
          ndwOverridden: lot.ndwOverridden,
        },
      },
    }),
  ];
  await tenant.db.batch(statements);
  await hedgeContract(tenant, delivery.contractId);
  await snapshotAfter(tenant, delivery.contractId, {
    event: 'goods_receipt',
    objectType: 'lot',
    objectId: lot.id,
    eventDate: lot.postingDate,
    detail: `lot ${lot.number} changed`,
  });
}

interface TotalsRow {
  deliveries: number;
  lots: number;
  nwwKg: string;
  ndwKg: string;
}

async function totals(tenant: Tenant, column: 'contract_id' | 'delivery_id', id: string) {
  const lotColumn = column === 'contract_id' ? 'l.contract_id' : 'l.delivery_id';
  const deliveryColumn = column === 'contract_id' ? 'd.contract_id' : 'd.id';
  const header = await tenant.db.first<TotalsRow>(
    `SELECT (SELECT COUNT(*)::int FROM deliveries d
              WHERE d.organisation_id = $1 AND ${deliveryColumn} = $2)
              AS deliveries, COUNT(*)::int AS lots,
            trim_scale(COALESCE(SUM(l.nww_kg), 0))::text AS "nwwKg",
            trim_scale(COALESCE(SUM(l.ndw_kg), 0))::text AS "ndwKg"
       FROM lots l WHERE l.organisation_id = $1 AND ${lotColumn} = $2`,
    [tenant.organisationId, id]
  );
  const elements = await tenant.db.query<{ element: string; kg: string }>(
    `SELECT e.element, trim_scale(SUM(e.kg))::text AS kg
       FROM lot_elements e JOIN lots l ON l.id = e.lot_id
      WHERE e.organisation_id = $1 AND ${lotColumn} = $2
      GROUP BY e.element ORDER BY MIN(e.sort_order), e.element`,
    [tenant.organisationId, id]
  );
  return { ...(header ?? { deliveries: 0, lots: 0, nwwKg: '0', ndwKg: '0' }), elements };
}

/** What the lots of a delivery add up to: wet and dry weight and kg per element. */
export async function getDeliveryTotals(tenant: Tenant, deliveryId: string): Promise<Totals> {
  return totals(tenant, 'delivery_id', deliveryId);
}

/** What all lots of a contract (through its call-offs and deliveries) add up to. */
export async function getContractTotals(tenant: Tenant, contractId: string): Promise<Totals> {
  return totals(tenant, 'contract_id', contractId);
}
