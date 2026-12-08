import { FieldInputError } from '../contracts/input-error.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getContractSummary } from '../contracts/contracts.server.js';
import { hedgeContract } from '../hedging/contract-sync.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import { getStorageLocation } from '../master-data/plants.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, calculate, roundQuantity, toDecimalString } from '../units/decimal.js';
import { getUnitSettings } from '../units/settings.server.js';
import { convertWith } from '../units/units.js';
import type { Direction } from '../contracts/contracts.js';
import {
  callOffInput,
  deliveryInput,
  lotInput,
  type CallOff,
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
  o.call_off_date AS "callOffDate", o.system_date AS "systemDate", o.posting_date AS "postingDate"`;

export async function listCallOffs(tenant: Tenant, filter: Filter = {}): Promise<CallOff[]> {
  return tenant.db.query<CallOff>(
    `SELECT ${callOffSelect} FROM call_offs o JOIN contracts c ON c.id = o.contract_id
      WHERE o.organisation_id = $1 AND ($2::text IS NULL OR o.contract_id = $2)
        AND ($3::text IS NULL OR c.direction = $3)
      ORDER BY c.number, o.number`,
    [tenant.organisationId, filter.contractId ?? null, filter.direction ?? null]
  );
}

export async function getCallOff(tenant: Tenant, id: string): Promise<CallOff | null> {
  return tenant.db.first<CallOff>(
    `SELECT ${callOffSelect} FROM call_offs o JOIN contracts c ON c.id = o.contract_id
      WHERE o.organisation_id = $1 AND o.id = $2`,
    [tenant.organisationId, id]
  );
}

const deliverySelect = `d.id, d.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  d.call_off_id AS "callOffId", o.number AS "callOffNumber", d.number, d.delivery_date AS "deliveryDate",
  d.container_type AS "containerType", d.system_date AS "systemDate", d.posting_date AS "postingDate"`;

export async function listDeliveries(
  tenant: Tenant,
  filter: Filter & { callOffId?: string } = {}
): Promise<Delivery[]> {
  return tenant.db.query<Delivery>(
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
}

export async function getDelivery(tenant: Tenant, id: string): Promise<Delivery | null> {
  return tenant.db.first<Delivery>(
    `SELECT ${deliverySelect} FROM deliveries d
       JOIN contracts c ON c.id = d.contract_id JOIN call_offs o ON o.id = d.call_off_id
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, id]
  );
}

type LotRow = Omit<Lot, 'elements'>;

const lotSelect = `l.id, l.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  l.delivery_id AS "deliveryId", d.number AS "deliveryNumber", l.number, ${num('l.nww_kg', 'nwwKg')},
  ${num('l.h2o_pct', 'h2oPct')}, ${num('l.ndw_kg', 'ndwKg')}, l.storage_location_id AS "storageLocationId",
  l.delivery_date AS "deliveryDate", l.system_date AS "systemDate", l.posting_date AS "postingDate"`;

async function withElements(tenant: Tenant, rows: LotRow[]): Promise<Lot[]> {
  if (rows.length === 0) return [];
  const elements = await tenant.db.query<LotElement & { lotId: string }>(
    `SELECT lot_id AS "lotId", element, ${num('percentage', 'percentage')}, ${num('kg', 'kg')}
       FROM lot_elements WHERE organisation_id = $1 AND lot_id = ANY($2::text[]) ORDER BY lot_id, sort_order`,
    [tenant.organisationId, rows.map((r) => r.id)]
  );
  return rows.map((row) => ({
    ...row,
    elements: elements
      .filter((e) => e.lotId === row.id)
      .map(({ lotId: _lotId, ...element }) => element),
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
  const item = await tenant.db.first<{ id: string }>(
    'SELECT id FROM contract_items WHERE organisation_id = $1 AND contract_id = $2 AND id = $3',
    [tenant.organisationId, contract.id, input.itemId]
  );
  if (!item) throw new DeliveryInputError('itemId', 'Choose an item of this contract');
  const id = newId('co');
  await tenant.db.batch([
    sql(
      `INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date,
                              posting_date, created_by)
       SELECT $1, $2, $3, $4, $5 || '/' || lpad((COUNT(*) + 1)::text, 2, '0'), $6, $7, $8, $9, $10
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
      tenant.userId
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
      details: { contractId: contract.id },
    }),
  ]);
  return id;
}

/** Create a delivery under a call-off (and so under its contract). Returns its id. */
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
  await tenant.db.batch([
    sql(
      `INSERT INTO deliveries (id, organisation_id, contract_id, call_off_id, number, delivery_date,
                               container_type, posting_date, created_by)
       SELECT $1, $2, $3, $4, $5 || '/' || (COUNT(*) + 1)::text, $6, $7, $8, $9
         FROM deliveries WHERE call_off_id = $4`,
      id,
      tenant.organisationId,
      callOff.contractId,
      callOff.id,
      callOff.number,
      input.deliveryDate,
      input.containerType,
      postingDate,
      tenant.userId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'delivery.created',
      objectType: 'delivery',
      objectId: id,
      details: { callOffId: callOff.id },
    }),
  ]);
  return id;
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
  if (input.storageLocationId && !(await getStorageLocation(tenant, input.storageLocationId))) {
    throw new DeliveryInputError('storageLocationId', 'Choose one of your storage locations');
  }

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
  const kg = (a: Parameters<typeof roundQuantity>[0]) =>
    toDecimalString(roundQuantity(a, rounding), rounding.quantityDecimals)
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
  const nwwKg = kg(nww);
  const ndwKg = kg(ndwExact);
  if (Number(ndwKg) > Number(nwwKg)) {
    throw new DeliveryInputError('ndw', 'The dry weight cannot exceed the wet weight');
  }
  if (Number(ndwKg) <= 0) throw new DeliveryInputError('ndw', 'The dry weight must be above 0');

  const id = newId('lot');
  const statements: Statement[] = [
    sql(
      `INSERT INTO lots (id, organisation_id, contract_id, delivery_id, number, nww_kg, h2o_pct, ndw_kg,
                         storage_location_id, delivery_date, posting_date, created_by)
       SELECT $1, $2, $3, $4, $5 || '/' || lpad((COUNT(*) + 1)::text, 2, '0'), $6, $7, $8, $9, $10, $11, $12
         FROM lots WHERE delivery_id = $4`,
      id,
      tenant.organisationId,
      delivery.contractId,
      delivery.id,
      delivery.number,
      nwwKg,
      input.h2oPct,
      ndwKg,
      input.storageLocationId,
      input.deliveryDate,
      postingDate,
      tenant.userId
    ),
    provenanceStatement(tenant, {
      objectType: 'lot',
      objectId: id,
      field: 'nwwKg',
      value: nwwKg,
      trigger: 'quantity',
      mode: 'manual',
      ...(input.unit === 'kg'
        ? {}
        : {
            formula: 'NWW entered in the lot unit converted to kg',
            inputs: [{ name: 'NWW entered', value: `${input.nww} ${input.unit}` }],
          }),
    }),
    provenanceStatement(
      tenant,
      given
        ? {
            objectType: 'lot',
            objectId: id,
            field: 'ndwKg',
            value: ndwKg,
            trigger: 'manual',
            mode: 'manual',
          }
        : {
            objectType: 'lot',
            objectId: id,
            field: 'ndwKg',
            value: ndwKg,
            trigger: 'quantity',
            mode: 'automatic',
            formula: 'NWW × (100 − H2O %) / 100',
            inputs: [
              { name: 'NWW', value: nwwKg, source: 'kg' },
              { name: 'H2O %', value: input.h2oPct },
            ],
          }
    ),
  ];
  const elementKgs: { element: string; kg: string }[] = [];
  input.elements.forEach((e, n) => {
    const elementKg = kg(
      calculate(
        ({ mul, div }) => mul(ndwExact, div(amount(e.percentage), amount('100'))),
        (a) => a
      )
    );
    elementKgs.push({ element: e.element, kg: elementKg });
    statements.push(
      provenanceStatement(tenant, {
        objectType: 'lot',
        objectId: id,
        field: `pct:${e.element}`,
        value: e.percentage,
        trigger: 'quality',
        mode: 'manual',
      }),
      sql(
        `INSERT INTO lot_elements (id, organisation_id, lot_id, element, percentage, kg, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        newId('lel'),
        tenant.organisationId,
        id,
        e.element,
        e.percentage,
        elementKg,
        n
      ),
      provenanceStatement(tenant, {
        objectType: 'lot',
        objectId: id,
        field: `kg:${e.element}`,
        value: elementKg,
        trigger: 'quality',
        mode: 'automatic',
        formula: `NDW × ${e.element} % / 100`,
        inputs: [
          { name: 'NDW', value: ndwKg, source: 'kg' },
          { name: `${e.element} %`, value: e.percentage },
        ],
      })
    );
  });
  statements.push(
    provenanceStatement(tenant, {
      objectType: 'lot',
      objectId: id,
      field: 'h2oPct',
      value: input.h2oPct,
      trigger: 'quality',
      mode: 'manual',
    })
  );
  // The roll-up figures of the delivery and of the contract, each with what it added up from.
  const rollUps: [string, string, Totals][] = [
    ['delivery', delivery.id, await getDeliveryTotals(tenant, delivery.id)],
    ['contract', delivery.contractId, await getContractTotals(tenant, delivery.contractId)],
  ];
  for (const [objectType, objectId, before] of rollUps) {
    const figures: [string, string, string][] = [
      ['nwwKg', before.nwwKg, nwwKg],
      ['ndwKg', before.ndwKg, ndwKg],
      ...elementKgs.map((e): [string, string, string] => [
        `kg:${e.element}`,
        before.elements.find((b) => b.element === e.element)?.kg ?? '0',
        e.kg,
      ]),
    ];
    for (const [field, previous, added] of figures) {
      statements.push(
        provenanceStatement(tenant, {
          objectType,
          objectId,
          field,
          value: kg(add(amount(previous), amount(added))),
          trigger: 'quantity',
          mode: 'automatic',
          formula: 'previous total + lot',
          inputs: [
            { name: 'previous total', value: previous, source: 'kg' },
            { name: 'lot', value: added, source: `kg, lot ${id}` },
          ],
        })
      );
    }
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'lot.created',
      objectType: 'lot',
      objectId: id,
      details: { deliveryId: delivery.id },
    })
  );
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
