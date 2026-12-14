import { z } from 'zod';
import { isIsoDate } from '../posting/dates.js';
import { FieldInputError } from './input-error.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { getReference, type MetalReferenceRow } from '../master-data/references.server.js';
import {
  defaultQualityFromTypicalAnalysis,
  materialExists,
} from '../master-data/materials.server.js';
import { syncAutomaticCallOffs } from '../deliveries/auto-call-off.server.js';
import { hedgeContract } from '../hedging/contract-sync.server.js';
import { PROVISIONAL_QP } from '../hedging/input.js';
import { addMonths } from '../hedging/qp.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import { penaltiesAfter } from './penalty-engine.server.js';
import { pickPartner } from '../partners/partners.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { chargeDirectionLabels } from './charges.js';
import { otherConditionField, type OtherCondition } from './other-conditions.js';
import { DEFAULT_INCOTERM_VERSION } from './incoterms.js';
import { penaltyField, penaltyUnitLabels, type Penalty } from './penalties.js';
import {
  contractInput,
  eventMonth,
  partnerRoleOf,
  qpEvents,
  type PricingKind,
  type QpEvent,
  type ContainerLimit,
  type Charge,
  type ContractDetail,
  type ContractItem,
  type ContractListRow,
  type ContractSummary,
  type Direction,
  type ParsedContractInput,
  type PricingCondition,
  type PricingLine,
  type QualityLine,
} from './contracts.js';

export { contractInput };

const isoDateInput = z.string().trim().refine(isIsoDate, 'Enter a valid date');

/** A reference in the contract (partner, material, metal reference) is not in this organisation. */
export class ContractInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'ContractInputError';
  }
}

const num = (column: string, alias: string) => `trim_scale(${column})::text AS "${alias}"`;

const summarySelect = `c.id, c.direction, c.number, c.partner_id AS "partnerId", p.name AS "partnerName",
  p.number AS "partnerNumber", c.start_date AS "startDate", c.end_date AS "endDate", c.currency,
  c.status, c.system_date AS "systemDate", c.posting_date AS "postingDate",
  c.external_number AS "externalNumber", c.counterparty_reference AS "counterpartyReference",
  c.our_reference AS "ourReference", c.incoterm, c.incoterm_place AS "incotermPlace",
  c.incoterm_version AS "incotermVersion", c.contract_type AS "contractType"`;

/** The organisation's contracts by number, with the materials of their items; `direction` narrows to purchase or sales. */
export async function listContracts(
  tenant: Tenant,
  filter: { direction?: Direction } = {}
): Promise<ContractListRow[]> {
  const rows = await tenant.db.query<ContractSummary>(
    `SELECT ${summarySelect}
       FROM contracts c JOIN business_partners p ON p.id = c.partner_id AND p.organisation_id = c.organisation_id
      WHERE c.organisation_id = $1 AND ($2::text IS NULL OR c.direction = $2)
      ORDER BY c.number`,
    [tenant.organisationId, filter.direction ?? null]
  );
  const items = await tenant.db.query<{
    contractId: string;
    id: string;
    code: string;
    name: string;
  }>(
    `SELECT DISTINCT i.contract_id AS "contractId", m.id, m.code, m.name
       FROM contract_items i
       JOIN contracts c ON c.id = i.contract_id AND c.organisation_id = i.organisation_id
       JOIN materials m ON m.id = i.material_id AND m.organisation_id = i.organisation_id
      WHERE i.organisation_id = $1 AND ($2::text IS NULL OR c.direction = $2)
      ORDER BY m.code`,
    [tenant.organisationId, filter.direction ?? null]
  );
  return rows.map((row) => ({
    ...row,
    materials: items
      .filter((i) => i.contractId === row.id)
      .map(({ id, code, name }) => ({ id, code, name })),
  }));
}

export async function getContractSummary(
  tenant: Tenant,
  id: string
): Promise<ContractSummary | null> {
  return tenant.db.first<ContractSummary>(
    `SELECT ${summarySelect}
       FROM contracts c JOIN business_partners p ON p.id = c.partner_id AND p.organisation_id = c.organisation_id
      WHERE c.organisation_id = $1 AND c.id = $2`,
    [tenant.organisationId, id]
  );
}

type ItemRow = Omit<ContractItem, 'quality' | 'pricing'>;

/**
 * The items of a contract with their quality lines and pricing conditions, by line number.
 * Empty for a contract that is not this organisation's. The hedging engine reads pricing from here.
 */
export async function listContractItems(
  tenant: Tenant,
  contractId: string
): Promise<ContractItem[]> {
  const items = await tenant.db.query<ItemRow>(
    `SELECT i.id, i.contract_id AS "contractId", i.line_no AS "lineNo", i.material_id AS "materialId",
            m.code AS "materialCode", m.name AS "materialName", ${num('i.quantity', 'quantity')},
            i.unit, ${num('i.tolerance_pct', 'tolerancePct')}, i.quality_spec AS "qualitySpec",
            i.tolerance_option_holder AS "toleranceOption", i.quantity_basis AS "quantityBasis",
            i.quantity_basis_element AS "quantityBasisElement",
            i.origin_country AS "originCountry", i.origin_text AS "originText"
       FROM contract_items i JOIN materials m ON m.id = i.material_id AND m.organisation_id = i.organisation_id
      WHERE i.organisation_id = $1 AND i.contract_id = $2 ORDER BY i.line_no`,
    [tenant.organisationId, contractId]
  );
  if (items.length === 0) return [];
  const quality = await tenant.db.query<QualityLine & { itemId: string }>(
    `SELECT q.item_id AS "itemId", q.element, ${num('q.percentage', 'percentage')}, q.basis,
            ${num('q.min_pct', 'minPct')}, ${num('q.max_pct', 'maxPct')},
            ${num('q.contractual_pct', 'contractualPct')}
       FROM contract_item_quality q JOIN contract_items i ON i.id = q.item_id
      WHERE q.organisation_id = $1 AND i.contract_id = $2 ORDER BY q.item_id, q.sort_order`,
    [tenant.organisationId, contractId]
  );
  const pricing = await listPricingConditions(tenant, contractId);
  return items.map((item) => ({
    ...item,
    quality: quality
      .filter((q) => q.itemId === item.id)
      .map(({ itemId: _itemId, ...line }) => line),
    pricing: pricing.filter((p) => p.itemId === item.id),
  }));
}

/**
 * Every pricing condition of a contract (final and provisional lines): metal reference, kind, payable %,
 * QP rule (and event), quantity and unit. Settlement and hedging read the final ones (`finalLines`).
 */
export async function listPricingConditions(
  tenant: Tenant,
  contractId: string
): Promise<PricingCondition[]> {
  return tenant.db.query<PricingCondition>(
    `SELECT pc.id, pc.item_id AS "itemId", pc.kind, pc.metal_reference_id AS "metalReferenceId", pc.metal,
            r.name AS "referenceName", ${num('pc.payable_pct', 'payablePct')},
            pc.qp_rule AS "qpRule", pc.qp_n AS "qpN", pc.qp_offset AS "qpOffset", pc.qp_month AS "qpMonth",
            pc.qp_event AS "qpEvent", ${num('pc.quantity', 'quantity')}, pc.unit
       FROM contract_pricing_conditions pc
       JOIN contract_items i ON i.id = pc.item_id
       JOIN metal_references r ON r.id = pc.metal_reference_id AND r.organisation_id = pc.organisation_id
      WHERE pc.organisation_id = $1 AND i.contract_id = $2
      ORDER BY i.line_no, pc.sort_order`,
    [tenant.organisationId, contractId]
  );
}

/** The pricing lines of a contract (final and provisional, `kind` tells which), by item and metal. */
export async function listPricingLines(tenant: Tenant, contractId: string): Promise<PricingLine[]> {
  return tenant.db.query<PricingLine>(
    `SELECT l.id, l.contract_id AS "contractId", l.item_id AS "itemId",
            l.metal_reference_id AS "metalReferenceId", l.metal, r.name AS "referenceName",
            ${num('l.payable_pct', 'payablePct')}, l.qp_rule AS "qpRule", l.qp_n AS "qpN",
            l.qp_offset AS "qpOffset", l.qp_month AS "qpMonth", l.qp_event AS "qpEvent",
            l.kind, l.qp_estimated AS "qpEstimated", ${num('l.quantity', 'quantity')},
            l.unit, l.status, l.posting_date AS "postingDate"
       FROM pricing_lines l
       JOIN contract_items i ON i.id = l.item_id
       JOIN metal_references r ON r.id = l.metal_reference_id AND r.organisation_id = l.organisation_id
      WHERE l.organisation_id = $1 AND l.contract_id = $2
      ORDER BY i.line_no, r.name, l.kind`,
    [tenant.organisationId, contractId]
  );
}

export async function getContract(tenant: Tenant, id: string): Promise<ContractDetail | null> {
  const summary = await getContractSummary(tenant, id);
  if (!summary) return null;
  const header = await tenant.db.first<{
    provisionalPct: string;
    spotExchangeRate: string;
    deliveryDate: string | null;
    fixedCosts: string | null;
    freightReimbursement: string | null;
    freightReimbursementCap: string | null;
    expectedDeliveryMonth: string | null;
    expectedShipmentMonth: string | null;
    paymentDaysProvisional: number | null;
    paymentDaysFinal: number | null;
    holdingTitleDate: string | null;
  }>(
    `SELECT ${num('provisional_pct', 'provisionalPct')}, ${num('spot_exchange_rate', 'spotExchangeRate')},
            delivery_date AS "deliveryDate", ${num('fixed_costs', 'fixedCosts')},
            ${num('freight_reimbursement', 'freightReimbursement')},
            ${num('freight_reimbursement_cap', 'freightReimbursementCap')},
            expected_delivery_month AS "expectedDeliveryMonth",
            expected_shipment_month AS "expectedShipmentMonth",
            payment_days_provisional AS "paymentDaysProvisional",
            payment_days_final AS "paymentDaysFinal", holding_title_date AS "holdingTitleDate"
       FROM contracts WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
  const charges = await tenant.db.query<Charge>(
    `SELECT code, description, ${num('amount_per_wmt', 'amountPerWmt')}, unit_basis AS "unitBasis",
            direction, element, currency FROM contract_charges
      WHERE organisation_id = $1 AND contract_id = $2 ORDER BY sort_order`,
    [tenant.organisationId, id]
  );
  const otherConditions = await listOtherConditions(tenant, id);
  const penalties = await listPenalties(tenant, id);
  const containerLimits = await tenant.db.query<ContainerLimit>(
    `SELECT container_type AS "containerType", ${num('max_wmt', 'maxWmt')} FROM contract_container_limits
      WHERE organisation_id = $1 AND contract_id = $2 ORDER BY sort_order`,
    [tenant.organisationId, id]
  );
  return {
    ...summary,
    provisionalPct: header?.provisionalPct ?? '90',
    spotExchangeRate: header?.spotExchangeRate ?? '1',
    deliveryDate: header?.deliveryDate ?? null,
    fixedCosts: header?.fixedCosts ?? null,
    freightReimbursement: header?.freightReimbursement ?? null,
    freightReimbursementCap: header?.freightReimbursementCap ?? null,
    expectedDeliveryMonth: header?.expectedDeliveryMonth ?? null,
    expectedShipmentMonth: header?.expectedShipmentMonth ?? null,
    paymentDaysProvisional: header?.paymentDaysProvisional ?? null,
    paymentDaysFinal: header?.paymentDaysFinal ?? null,
    holdingTitleDate: header?.holdingTitleDate ?? null,
    charges,
    otherConditions,
    penalties,
    containerLimits,
    items: await listContractItems(tenant, id),
  };
}

/**
 * The other pricing conditions of a contract (lump sums, see other-conditions.ts) by line number.
 * Empty for a contract that is not this organisation's, and for one saved before they existed.
 */
export async function listOtherConditions(
  tenant: Tenant,
  contractId: string
): Promise<OtherCondition[]> {
  return tenant.db.query<OtherCondition>(
    `SELECT line_no AS "lineNo", description, direction, ${num('amount', 'amount')}, currency
       FROM contract_other_conditions
      WHERE organisation_id = $1 AND contract_id = $2 ORDER BY line_no`,
    [tenant.organisationId, contractId]
  );
}

/**
 * The impurity penalty schedule of a contract (see penalties.ts) by line number. Empty for a contract
 * that is not this organisation's and for one with no penalty clause.
 */
export async function listPenalties(tenant: Tenant, contractId: string): Promise<Penalty[]> {
  return tenant.db.query<Penalty>(
    `SELECT line_no AS "lineNo", item_line_no AS "itemLineNo", elements, unit,
            ${num('free_limit', 'freeLimit')}, ${num('step', 'step')},
            ${num('rate_per_step', 'ratePerStep')}, currency, rate_basis AS "rateBasis",
            ${num('rejection_limit', 'rejectionLimit')}, pro_rata AS "proRata", ${num('cap', 'cap')}
       FROM contract_penalties
      WHERE organisation_id = $1 AND contract_id = $2 ORDER BY line_no`,
    [tenant.organisationId, contractId]
  );
}

export interface ResolvedCondition {
  conditionId: string;
  lineId: string;
  kind: PricingKind;
  qpEvent: QpEvent | null;
  metalReferenceId: string;
  metal: string;
  payablePct: string;
  qpRule: string;
  qpN: number | null;
  qpOffset: number | null;
  qpMonth: string | null;
  quantity: string;
  unit: string;
  quantityFromItem: boolean;
  /** The reference's name and market (publisher), for the hedging engine. */
  referenceName: string;
  market: string;
  /** No condition row: the default provisional pricing line of a metal that has no provisional condition. */
  implicit?: true;
}

export interface ResolvedItem {
  itemId: string;
  existing: boolean;
  lineNo: number;
  input: ParsedContractInput['items'][number];
  quality: QualityLine[];
  conditions: ResolvedCondition[];
}

/** What the caller already read (and checked against this organisation), so it is not read again. */
export interface KnownReads {
  partner?: { id: string; role: string };
  references?: ReadonlyMap<string, MetalReferenceRow>;
}

/**
 * Check every reference of the input against this organisation (partner with the right role,
 * materials, metal references), fill in the quality from the material's typical analysis where
 * the item gives none, and give every condition its id. Throws ContractInputError.
 */
async function resolve(
  tenant: Tenant,
  input: ParsedContractInput,
  existing: { items: Map<number, string>; lines: Map<string, string> },
  known: KnownReads = {}
): Promise<ResolvedItem[]> {
  const eventDates = {
    deliveryDate: input.deliveryDate,
    holdingTitleDate: input.holdingTitleDate,
  };
  const role = partnerRoleOf[input.direction];
  const partnerOk =
    known.partner?.id === input.partnerId
      ? known.partner.role === role
      : Boolean(await pickPartner(tenant, input.partnerId, role));
  if (!partnerOk) {
    throw new ContractInputError('partnerId', `Choose one of your ${role}s`);
  }
  const resolved: ResolvedItem[] = [];
  // One read per reference, not per pricing condition: every database call is a Worker subrequest.
  const references = new Map<string, ReturnType<typeof getReference>>();
  const referenceOf = (id: string) => {
    let r = references.get(id);
    if (!r) {
      const read = known.references?.get(id);
      r = read ? Promise.resolve(read) : getReference(tenant, id);
      references.set(id, r);
    }
    return r;
  };
  for (const [index, item] of input.items.entries()) {
    const path = `items.${index}`;
    if (!(await materialExists(tenant, item.materialId))) {
      throw new ContractInputError(`${path}.materialId`, 'Choose one of your materials');
    }
    let quality: QualityLine[];
    if (item.quality) quality = item.quality;
    else quality = (await defaultQualityFromTypicalAnalysis(tenant, item.materialId))?.lines ?? [];
    if (new Set(quality.map((q) => q.element)).size !== quality.length) {
      throw new ContractInputError(`${path}.quality`, 'Each element once per item');
    }
    const itemId = existing.items.get(index + 1) ?? newId('ci');
    const conditions: ResolvedCondition[] = [];
    const metalsByKind: Record<PricingKind, Set<string>> = {
      final: new Set(),
      provisional: new Set(),
    };
    for (const [c, condition] of item.pricing.entries()) {
      const reference = await referenceOf(condition.metalReferenceId);
      if (!reference) {
        throw new ContractInputError(
          `${path}.pricing.${c}.metalReferenceId`,
          'Choose one of your metal references'
        );
      }
      if (condition.kind === 'provisional' && metalsByKind.provisional.has(reference.metal)) {
        throw new ContractInputError(
          `${path}.pricing.${c}.kind`,
          `${reference.metal} already has a provisional line: at most one per metal`
        );
      }
      metalsByKind[condition.kind].add(reference.metal);
      const qpEvent = condition.qpEvent ?? null;
      // A month average of a stated month (no event) keeps month_average with that month plus its M+
      // (bug 6b1f1136); the month is then fixed by the contract, so no offset is kept.
      const statedMonth =
        condition.qpRule === 'month_average' && !qpEvent && condition.qpMonth
          ? addMonths(condition.qpMonth, condition.qpOffset ?? 0)
          : null;
      const qpOffset =
        condition.qpRule === 'spot' || condition.qpRule === 'fixed_month' || statedMonth
          ? null
          : (condition.qpOffset ?? 0);
      conditions.push({
        conditionId: newId('cpc'),
        lineId: existing.lines.get(`${itemId}:${reference.id}:${condition.kind}`) ?? newId('pl'),
        kind: condition.kind,
        qpEvent,
        metalReferenceId: reference.id,
        metal: reference.metal,
        referenceName: reference.name,
        market: reference.source,
        payablePct: condition.payablePct,
        qpRule: condition.qpRule,
        qpN: condition.qpRule === 'first_n_business_days' ? (condition.qpN ?? null) : null,
        qpOffset,
        // An event month stays null until the event's date is known (then event month + offset).
        qpMonth: qpEvent
          ? eventMonth(qpEvent, qpOffset, eventDates)
          : condition.qpRule === 'fixed_month'
            ? (condition.qpMonth ?? null)
            : statedMonth,
        quantity: condition.quantity ?? item.quantity,
        unit: condition.unit ?? item.unit,
        quantityFromItem: !condition.quantity,
      });
    }
    // Every metal on the item needs a final line; a provisional line is optional.
    for (const [c, condition] of conditions.entries()) {
      if (condition.kind === 'provisional' && !metalsByKind.final.has(condition.metal)) {
        throw new ContractInputError(
          `${path}.pricing.${c}.kind`,
          `${condition.metal} needs a final pricing line: a provisional line is optional, the final one is not`
        );
      }
    }
    // Every payable metal has a provisional pricing line too (AC "one provisional and one final"): a metal
    // with no provisional condition gets one with the default QP (first 10 business days of the month of
    // the same event as its final line), kept on the pricing line only.
    for (const final of conditions.filter((c) => c.kind === 'final')) {
      if (metalsByKind.provisional.has(final.metal)) continue;
      conditions.push({
        ...final,
        conditionId: newId('cpc'),
        lineId:
          existing.lines.get(`${itemId}:${final.metalReferenceId}:provisional`) ?? newId('pl'),
        kind: 'provisional',
        qpRule: PROVISIONAL_QP.rule,
        qpN: PROVISIONAL_QP.params.n ?? null,
        qpOffset: PROVISIONAL_QP.params.offset ?? 0,
        qpMonth: final.qpEvent ? eventMonth(final.qpEvent, 0, eventDates) : null,
        implicit: true,
      });
      metalsByKind.provisional.add(final.metal);
    }
    resolved.push({
      itemId,
      existing: existing.items.has(index + 1),
      lineNo: index + 1,
      input: item,
      quality,
      conditions,
    });
  }
  return resolved;
}

/** The writes of everything under a contract: charges, limits, items, quality, conditions, pricing lines. */
function childStatements(
  tenant: Tenant,
  contractId: string,
  input: ParsedContractInput,
  items: ResolvedItem[],
  postingDate: string,
  keepItemIds: readonly string[]
): Statement[] {
  const org = tenant.organisationId;
  const out: Statement[] = [
    sql(
      'DELETE FROM contract_charges WHERE organisation_id = $1 AND contract_id = $2',
      org,
      contractId
    ),
    sql(
      'DELETE FROM contract_container_limits WHERE organisation_id = $1 AND contract_id = $2',
      org,
      contractId
    ),
    sql(
      'DELETE FROM contract_other_conditions WHERE organisation_id = $1 AND contract_id = $2',
      org,
      contractId
    ),
    sql(
      'DELETE FROM contract_penalties WHERE organisation_id = $1 AND contract_id = $2',
      org,
      contractId
    ),
    // Items that are no longer on the contract go, with their conditions and pricing lines.
    sql(
      'DELETE FROM contract_items WHERE organisation_id = $1 AND contract_id = $2 AND NOT (id = ANY($3::text[]))',
      org,
      contractId,
      keepItemIds
    ),
  ];
  input.charges.forEach((charge, i) =>
    out.push(
      sql(
        `INSERT INTO contract_charges (id, organisation_id, contract_id, code, description, amount_per_wmt, sort_order,
                                       unit_basis, element, currency, direction)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        newId('cch'),
        org,
        contractId,
        charge.code,
        charge.description,
        charge.amountPerWmt,
        i,
        charge.unitBasis,
        charge.element,
        charge.currency ?? input.currency,
        charge.direction
      )
    )
  );
  input.otherConditions.forEach((other, i) =>
    out.push(
      sql(
        `INSERT INTO contract_other_conditions (id, organisation_id, contract_id, line_no, description, direction,
                                                amount, currency, posting_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        newId('coc'),
        org,
        contractId,
        i + 1,
        other.description,
        other.direction,
        other.amount,
        other.currency ?? input.currency,
        postingDate
      ),
      provenanceStatement(tenant, {
        objectType: 'contract',
        objectId: contractId,
        field: otherConditionField(i + 1),
        value: other.amount,
        trigger: 'pricing_conditions',
        mode: 'manual',
        formula: `lump sum for the whole contract, ${other.direction === 'add' ? 'added to' : 'deducted from'} the contract value`,
        inputs: [
          { name: 'description', value: other.description },
          { name: 'effect', value: chargeDirectionLabels[other.direction] },
          { name: 'currency', value: other.currency ?? input.currency },
        ],
      })
    )
  );
  penaltiesAudit(input).forEach((p) =>
    out.push(
      sql(
        `INSERT INTO contract_penalties (id, organisation_id, contract_id, line_no, item_line_no, elements, unit,
                                         free_limit, step, rate_per_step, currency, rate_basis, rejection_limit,
                                         pro_rata, cap, posting_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        newId('cpn'),
        org,
        contractId,
        p.lineNo,
        p.itemLineNo,
        p.elements,
        p.unit,
        p.freeLimit,
        p.step,
        p.ratePerStep,
        p.currency,
        p.rateBasis,
        p.rejectionLimit,
        p.proRata,
        p.cap,
        postingDate
      ),
      provenanceStatement(tenant, {
        objectType: 'contract',
        objectId: contractId,
        field: penaltyField(p.lineNo),
        value: p.ratePerStep,
        trigger: 'pricing_conditions',
        mode: 'manual',
        formula: `impurity penalty for ${p.elements}: rate per step above the free limit`,
        inputs: [
          { name: 'elements', value: p.elements },
          { name: 'free limit', value: `${p.freeLimit} ${penaltyUnitLabels[p.unit]}` },
          { name: 'step', value: `${p.step} ${penaltyUnitLabels[p.unit]}` },
          { name: 'currency', value: p.currency },
        ],
      })
    )
  );
  input.containerLimits.forEach((limit, i) =>
    out.push(
      sql(
        `INSERT INTO contract_container_limits (id, organisation_id, contract_id, container_type, max_wmt, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        newId('ccl'),
        org,
        contractId,
        limit.containerType,
        limit.maxWmt,
        i
      )
    )
  );
  for (const item of items) {
    const { input: i } = item;
    out.push(
      item.existing
        ? sql(
            `UPDATE contract_items SET material_id = $1, quantity = $2, unit = $3, tolerance_pct = $4, quality_spec = $5,
                    tolerance_option_holder = $8, quantity_basis = $9, quantity_basis_element = $10,
                    origin_country = $11, origin_text = $12
              WHERE organisation_id = $6 AND id = $7`,
            i.materialId,
            i.quantity,
            i.unit,
            i.tolerancePct,
            i.qualitySpec,
            org,
            item.itemId,
            i.toleranceOption ?? null,
            i.quantityBasis ?? null,
            i.quantityBasisElement ?? null,
            i.originCountry ?? null,
            i.originText ?? null
          )
        : sql(
            `INSERT INTO contract_items (id, organisation_id, contract_id, line_no, material_id, quantity, unit, tolerance_pct, quality_spec,
                                         tolerance_option_holder, quantity_basis, quantity_basis_element,
                                         origin_country, origin_text)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            item.itemId,
            org,
            contractId,
            item.lineNo,
            i.materialId,
            i.quantity,
            i.unit,
            i.tolerancePct,
            i.qualitySpec,
            i.toleranceOption ?? null,
            i.quantityBasis ?? null,
            i.quantityBasisElement ?? null,
            i.originCountry ?? null,
            i.originText ?? null
          ),
      sql(
        'DELETE FROM contract_item_quality WHERE organisation_id = $1 AND item_id = $2',
        org,
        item.itemId
      ),
      sql(
        'DELETE FROM contract_pricing_conditions WHERE organisation_id = $1 AND item_id = $2',
        org,
        item.itemId
      ),
      // Pricing lines of metals the item no longer prices.
      sql(
        "DELETE FROM pricing_lines WHERE organisation_id = $1 AND item_id = $2 AND NOT (metal_reference_id || ':' || kind = ANY($3::text[]))",
        org,
        item.itemId,
        item.conditions.map((c) => `${c.metalReferenceId}:${c.kind}`)
      ),
      provenanceStatement(tenant, {
        objectType: 'contract_item',
        objectId: item.itemId,
        field: 'quantity',
        value: i.quantity,
        trigger: 'manual',
        mode: 'manual',
      }),
      provenanceStatement(tenant, {
        objectType: 'contract_item',
        objectId: item.itemId,
        field: 'tolerancePct',
        value: i.tolerancePct,
        trigger: 'manual',
        mode: 'manual',
      })
    );
    item.quality.forEach((line, n) =>
      out.push(
        sql(
          `INSERT INTO contract_item_quality (id, organisation_id, item_id, element, percentage, basis, sort_order, min_pct, max_pct, contractual_pct)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          newId('ciq'),
          org,
          item.itemId,
          line.element,
          line.percentage,
          line.basis,
          n,
          line.minPct ?? null,
          line.maxPct ?? null,
          line.contractualPct ?? null
        )
      )
    );
    item.conditions.forEach((c, n) => {
      if (!c.implicit)
        out.push(
          sql(
            `INSERT INTO contract_pricing_conditions
             (id, organisation_id, item_id, metal_reference_id, metal, payable_pct, qp_rule, qp_n, qp_offset, qp_month,
              quantity, unit, sort_order, kind, qp_event)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
            c.conditionId,
            org,
            item.itemId,
            c.metalReferenceId,
            c.metal,
            c.payablePct,
            c.qpRule,
            c.qpN,
            c.qpOffset,
            c.qpMonth,
            c.quantity,
            c.unit,
            n,
            c.kind,
            c.qpEvent
          )
        );
      out.push(
        // Saving a contract creates (or refreshes) the pricing line of every condition, final and
        // provisional; only a final line gets hedging lines.
        sql(
          `INSERT INTO pricing_lines
             (id, organisation_id, contract_id, item_id, metal_reference_id, metal, payable_pct, qp_rule, qp_n,
              qp_offset, qp_month, quantity, unit, posting_date, qp_event, kind)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           ON CONFLICT (item_id, metal_reference_id, kind) DO UPDATE SET
             metal = EXCLUDED.metal, payable_pct = EXCLUDED.payable_pct, qp_rule = EXCLUDED.qp_rule,
             qp_n = EXCLUDED.qp_n, qp_offset = EXCLUDED.qp_offset, qp_month = EXCLUDED.qp_month,
             quantity = EXCLUDED.quantity, unit = EXCLUDED.unit, qp_event = EXCLUDED.qp_event`,
          c.lineId,
          org,
          contractId,
          item.itemId,
          c.metalReferenceId,
          c.metal,
          c.payablePct,
          c.qpRule,
          c.qpN,
          c.qpOffset,
          c.qpMonth,
          c.quantity,
          c.unit,
          postingDate,
          c.qpEvent,
          c.kind
        ),
        provenanceStatement(
          tenant,
          c.quantityFromItem
            ? {
                objectType: 'pricing_line',
                objectId: c.lineId,
                field: 'quantity',
                value: c.quantity,
                trigger: 'pricing_conditions',
                mode: 'automatic',
                formula: 'contract item quantity',
                inputs: [
                  { name: 'contract item quantity', value: i.quantity, source: 'contract item' },
                ],
              }
            : {
                objectType: 'pricing_line',
                objectId: c.lineId,
                field: 'quantity',
                value: c.quantity,
                trigger: 'manual',
                mode: 'manual',
              }
        ),
        provenanceStatement(tenant, {
          objectType: 'pricing_line',
          objectId: c.lineId,
          field: 'payablePct',
          value: c.payablePct,
          trigger: 'manual',
          mode: 'manual',
        })
      );
    });
  }
  return out;
}

/** The three incoterm columns of a parsed input: the version defaults to 2020 when a rule is given. */
function incotermColumns(
  input: ParsedContractInput
): [string | null, string | null, string | null] {
  if (!input.incoterm) return [null, null, null];
  return [
    input.incoterm,
    input.incotermPlace ?? null,
    input.incotermVersion ?? DEFAULT_INCOTERM_VERSION,
  ];
}

/** Provenance of the figures typed on the contract header, charges and limits (all manual). */
function headerProvenance(
  tenant: Tenant,
  contractId: string,
  input: ParsedContractInput
): Statement[] {
  const manual = (field: string, value: string) =>
    provenanceStatement(tenant, {
      objectType: 'contract',
      objectId: contractId,
      field,
      value,
      trigger: 'manual',
      mode: 'manual',
    });
  return [
    manual('provisionalPct', input.provisionalPct),
    manual('spotExchangeRate', input.spotExchangeRate),
    ...(input.fixedCosts ? [manual('fixedCosts', input.fixedCosts)] : []),
    ...(input.freightReimbursement
      ? [manual('freightReimbursement', input.freightReimbursement)]
      : []),
    ...(input.freightReimbursementCap
      ? [manual('freightReimbursementCap', input.freightReimbursementCap)]
      : []),
    ...input.charges.map((c) => manual(`charge:${c.code}`, c.amountPerWmt)),
    ...input.containerLimits.map((l) => manual(`limit:${l.containerType}`, l.maxWmt)),
  ];
}

/** The other pricing conditions as saved, for the audit row of the save. */
function otherConditionsAudit(input: ParsedContractInput) {
  return input.otherConditions.map((o, i) => ({
    lineNo: i + 1,
    description: o.description,
    direction: o.direction,
    amount: o.amount,
    currency: o.currency ?? input.currency,
  }));
}

/** The penalty schedule as saved, for the rows and the audit rows of the save. */
function penaltiesAudit(input: ParsedContractInput): Penalty[] {
  return input.penalties.map((p, i) => ({
    lineNo: i + 1,
    itemLineNo: p.itemLineNo,
    elements: p.elements,
    unit: p.unit,
    freeLimit: p.freeLimit,
    step: p.step,
    ratePerStep: p.ratePerStep,
    currency: p.currency ?? input.currency,
    rateBasis: p.rateBasis,
    rejectionLimit: p.rejectionLimit,
    proRata: p.proRata,
    cap: p.cap,
  }));
}

/**
 * The audit row of a change to the penalty schedule (who and when come with the audit row itself):
 * the schedule before and after. Nothing when the schedule is the same as before.
 */
function penaltiesChangeAudit(
  tenant: Tenant,
  contractId: string,
  before: readonly Penalty[],
  after: readonly Penalty[]
): Statement[] {
  // '0.20' typed and '0.2' read back are the same figure
  const canon = (rows: readonly Penalty[]) =>
    JSON.stringify(rows, (_key, v: unknown) =>
      typeof v === 'string' && /^\d+\.\d+$/.test(v) ? v.replace(/0+$/, '').replace(/\.$/, '') : v
    );
  if (canon(before) === canon(after)) return [];
  return [
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'contract.penalties_changed',
      objectType: 'contract',
      objectId: contractId,
      details: { before, after },
    }),
  ];
}

const numberPrefix: Record<Direction, string> = { purchase: 'PC', sales: 'SC' };

/**
 * Create a contract with its items and pricing conditions, and the pricing lines of those
 * conditions, in one atomic write with its audit and provenance rows. `postingDate` is already
 * validated (see postingDateSchema). Returns the new id.
 */
export async function createContract(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const { id, input, statements } = await planContractCreation(tenant, rawInput, postingDate);
  await tenant.db.batch(statements);
  await hedgeContract(tenant, id);
  await syncAutomaticCallOffs(tenant, id, input.contractType);
  await snapshotAfter(tenant, id, {
    event: 'contracting',
    objectType: 'contract',
    objectId: id,
    eventDate: postingDate,
  });
  return id;
}

/** A contract planned by `planContractCreation`: its id, input, resolved items and the writes. */
export interface PlannedContract {
  id: string;
  input: ParsedContractInput;
  items: ResolvedItem[];
  statements: Statement[];
}

/**
 * What `createContract` writes, without writing it: the contract, items, quality, charges, conditions and
 * pricing lines with their audit and provenance rows, for a caller that adds more writes to the same
 * atomic batch (a draft confirmed). `number` sets the contract number (PC000007) instead of the next one
 * worked out by the insert; a number already taken makes the batch fail. Throws ContractInputError.
 */
export async function planContractCreation(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string,
  options: { number?: string; known?: KnownReads } = {}
): Promise<PlannedContract> {
  const input = contractInput.parse(rawInput);
  const items = await resolve(tenant, input, { items: new Map(), lines: new Map() }, options.known);
  const id = newId('con');
  const prefix = options.number ?? numberPrefix[input.direction];
  // An aggregate either way, so the INSERT ... SELECT makes exactly one row.
  const numberSql = options.number
    ? 'COALESCE(MAX($4::text), $4::text)'
    : "$4 || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0')";
  const statements: Statement[] = [
    sql(
      `INSERT INTO contracts (id, organisation_id, direction, number, partner_id, start_date, end_date, currency,
                              provisional_pct, fixed_costs, freight_reimbursement, posting_date, created_by,
                              spot_exchange_rate, delivery_date, external_number, counterparty_reference,
                              our_reference, expected_delivery_month, expected_shipment_month,
                              payment_days_provisional, payment_days_final, freight_reimbursement_cap,
                              holding_title_date, incoterm, incoterm_place, incoterm_version, contract_type)
       SELECT $1, $2, $3, ${numberSql},
              $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULLIF($16::text, ''), NULLIF($17::text, ''),
              NULLIF($18::text, ''), $19, $20, $21, $22, $23, $24, $25, $26, $27, $28
         FROM contracts WHERE organisation_id = $2 AND direction = $3`,
      id,
      tenant.organisationId,
      input.direction,
      prefix,
      input.partnerId,
      input.startDate,
      input.endDate,
      input.currency,
      input.provisionalPct,
      input.fixedCosts,
      input.freightReimbursement,
      postingDate,
      tenant.userId,
      input.spotExchangeRate,
      input.deliveryDate,
      input.externalNumber ?? null,
      input.counterpartyReference ?? null,
      input.ourReference ?? null,
      input.expectedDeliveryMonth,
      input.expectedShipmentMonth,
      input.paymentDaysProvisional,
      input.paymentDaysFinal,
      input.freightReimbursementCap,
      input.holdingTitleDate,
      ...incotermColumns(input),
      input.contractType
    ),
    ...childStatements(
      tenant,
      id,
      input,
      items,
      postingDate,
      items.map((i) => i.itemId)
    ),
    ...headerProvenance(tenant, id, input),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'contract.created',
      objectType: 'contract',
      objectId: id,
      details: {
        direction: input.direction,
        items: items.length,
        otherConditions: otherConditionsAudit(input),
        penalties: penaltiesAudit(input),
      },
    }),
    ...penaltiesChangeAudit(tenant, id, [], penaltiesAudit(input)),
  ];
  return { id, input, items, statements };
}

/**
 * Save changes to a contract: the header, charges and limits are replaced; items are matched by
 * position (line number), so a pricing line keeps its id as long as its item and metal stay.
 * Direction never changes. False when the contract is not this organisation's.
 */
export async function updateContract(
  tenant: Tenant,
  id: string,
  rawInput: unknown
): Promise<boolean> {
  const current = await getContractSummary(tenant, id);
  if (!current) return false;
  const input = contractInput.parse(rawInput);
  if (input.direction !== current.direction) {
    throw new ContractInputError('direction', 'The direction of a contract cannot change');
  }
  const existingItems = await tenant.db.query<{ id: string; lineNo: number }>(
    'SELECT id, line_no AS "lineNo" FROM contract_items WHERE organisation_id = $1 AND contract_id = $2',
    [tenant.organisationId, id]
  );
  const existingLines = await tenant.db.query<{ id: string; itemId: string; ref: string }>(
    'SELECT id, item_id AS "itemId", metal_reference_id || \':\' || kind AS ref FROM pricing_lines WHERE organisation_id = $1 AND contract_id = $2',
    [tenant.organisationId, id]
  );
  const penaltiesBefore = await listPenalties(tenant, id);
  const items = await resolve(tenant, input, {
    items: new Map(existingItems.map((i) => [i.lineNo, i.id])),
    lines: new Map(existingLines.map((l) => [`${l.itemId}:${l.ref}`, l.id])),
  });
  await tenant.db.batch([
    sql(
      `UPDATE contracts SET partner_id = $1, start_date = $2, end_date = $3, currency = $4, provisional_pct = $5,
              fixed_costs = $6, freight_reimbursement = $7, spot_exchange_rate = $8, delivery_date = $9,
              external_number = CASE WHEN $10::text IS NULL THEN external_number ELSE NULLIF($10::text, '') END,
              counterparty_reference = CASE WHEN $11::text IS NULL THEN counterparty_reference ELSE NULLIF($11::text, '') END,
              our_reference = CASE WHEN $14::text IS NULL THEN our_reference ELSE NULLIF($14::text, '') END,
              expected_delivery_month = $15, expected_shipment_month = $16, payment_days_provisional = $17,
              payment_days_final = $18, freight_reimbursement_cap = $19, holding_title_date = $20,
              incoterm = $21, incoterm_place = $22, incoterm_version = $23,
              contract_type = $24,
              updated_at = now_iso()
        WHERE organisation_id = $12 AND id = $13`,
      input.partnerId,
      input.startDate,
      input.endDate,
      input.currency,
      input.provisionalPct,
      input.fixedCosts,
      input.freightReimbursement,
      input.spotExchangeRate,
      input.deliveryDate,
      input.externalNumber ?? null,
      input.counterpartyReference ?? null,
      tenant.organisationId,
      id,
      input.ourReference ?? null,
      input.expectedDeliveryMonth,
      input.expectedShipmentMonth,
      input.paymentDaysProvisional,
      input.paymentDaysFinal,
      input.freightReimbursementCap,
      input.holdingTitleDate,
      ...incotermColumns(input),
      input.contractType
    ),
    ...childStatements(
      tenant,
      id,
      input,
      items,
      current.postingDate,
      items.map((i) => i.itemId)
    ),
    ...headerProvenance(tenant, id, input),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'contract.updated',
      objectType: 'contract',
      objectId: id,
      details: {
        items: items.length,
        otherConditions: otherConditionsAudit(input),
        penalties: penaltiesAudit(input),
      },
    }),
    ...penaltiesChangeAudit(tenant, id, penaltiesBefore, penaltiesAudit(input)),
  ]);
  await hedgeContract(tenant, id);
  await syncAutomaticCallOffs(tenant, id, input.contractType);
  // The schedule may have changed: recalculate and audit (no call for a contract that never had one).
  if (penaltiesBefore.length > 0 || input.penalties.length > 0) {
    await penaltiesAfter(tenant, id, 'contract saved', { scheduled: true });
  }
  return true;
}

/**
 * Record the date of an event a pricing line's QP month can follow (`holding_title_certificate`, or
 * `delivery`, which is the contract's delivery date). The date is stored on the contract (audited, with
 * provenance), every event-based pricing line of that event gets its month (event month + M+ offset) and
 * the hedging lines are generated or updated from it. Returns false when the contract is not this
 * organisation's; throws ContractInputError for a date that is not an ISO date.
 */
export async function recordContractEvent(
  tenant: Tenant,
  contractId: string,
  event: QpEvent,
  date: unknown,
  options: { today?: string } = {}
): Promise<boolean> {
  if (!qpEvents.includes(event)) throw new ContractInputError('event', 'Unknown event');
  const parsed = isoDateInput.safeParse(date);
  if (!parsed.success) {
    throw new ContractInputError('date', 'Enter a valid date (YYYY-MM-DD)');
  }
  const isoDate = parsed.data;
  const org = tenant.organisationId;
  const contract = await getContractSummary(tenant, contractId);
  if (!contract) return false;
  const column = event === 'delivery' ? 'delivery_date' : 'holding_title_date';
  const field = event === 'delivery' ? 'deliveryDate' : 'holdingTitleDate';
  const conditions = await tenant.db.query<{
    id: string;
    itemId: string;
    referenceId: string;
    kind: PricingKind;
    offset: number | null;
  }>(
    `SELECT pc.id, pc.item_id AS "itemId", pc.metal_reference_id AS "referenceId", pc.kind,
            pc.qp_offset AS "offset"
       FROM contract_pricing_conditions pc JOIN contract_items i ON i.id = pc.item_id
      WHERE pc.organisation_id = $1 AND i.contract_id = $2 AND pc.qp_event = $3`,
    [org, contractId, event]
  );
  const dates = { deliveryDate: null, holdingTitleDate: null, [field]: isoDate };
  const statements: Statement[] = [
    sql(
      `UPDATE contracts SET ${column} = $1, updated_at = now_iso() WHERE organisation_id = $2 AND id = $3`,
      isoDate,
      org,
      contractId
    ),
    provenanceStatement(tenant, {
      objectType: 'contract',
      objectId: contractId,
      field,
      value: isoDate,
      trigger: 'manual',
      mode: 'manual',
    }),
  ];
  for (const c of conditions) {
    const month = eventMonth(event, c.offset, dates);
    statements.push(
      sql(
        'UPDATE contract_pricing_conditions SET qp_month = $1 WHERE organisation_id = $2 AND id = $3',
        month,
        org,
        c.id
      )
    );
    statements.push(
      sql(
        'UPDATE pricing_lines SET qp_month = $1 WHERE organisation_id = $2 AND item_id = $3 AND metal_reference_id = $4 AND kind = $5',
        month,
        org,
        c.itemId,
        c.referenceId,
        c.kind
      )
    );
  }
  statements.push(
    auditStatement({
      organisationId: org,
      userId: tenant.userId,
      action: 'contract.event_recorded',
      objectType: 'contract',
      objectId: contractId,
      details: { event, date: isoDate, lines: conditions.length },
    })
  );
  await tenant.db.batch(statements);
  await hedgeContract(tenant, contractId, options);
  return true;
}
