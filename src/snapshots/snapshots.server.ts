/**
 * Value snapshots (data access). A snapshot is written next to each event, by a hook in the write
 * path of the event (contract, lot, analysis, invoice, price): the value of the contract as the
 * system knows it right then, split into metal and non-metal, with its inputs and provenance.
 * Hooks never fail the write they follow: an error is logged and the snapshot is missing until
 * the next event.
 *
 * Why stored per event and not computed on read: contracts are edited in place and prices are
 * revised, so what the contract was worth at an earlier event cannot be rebuilt later from posted
 * history. Storing the inputs makes every later attribution reproducible.
 */
import { chargeBasisText } from '../contracts/charges.js';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { FieldInputError } from '../contracts/input-error.js';
import { getContract } from '../contracts/contracts.server.js';
import { penaltyAuditStatements, readContractPenalty } from '../contracts/penalty-engine.server.js';
import { finalLines, type ContractDetail, type PricingCondition } from '../contracts/contracts.js';
import { listLots } from '../deliveries/deliveries.server.js';
import { getInvoice } from '../invoices/invoices.server.js';
import { qpPrice, type QpPrice } from '../checks/qp.server.js';
import { metalSymbols } from '../checks/metals.server.js';
import { priceOn } from '../prices/prices.server.js';
import { listAnalyses } from '../quality/analysis.server.js';
import { activeStageCode } from '../quality/analysis.js';
import { activeQualityStages } from '../quality/stages.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { createLogger } from '../utils/logger.js';
import { errorMessage, reportNotice } from '../notices/notices.server.js';
import { add, amount, div, mul, roundTo, sub, type Amount } from '../units/decimal.js';
import { convert } from '../units/units.js';
import {
  attribute,
  plain,
  snapshotEventLabels,
  snapshotEventTriggers,
  snapshotValue,
  waterfallChoiceError,
  defaultWaterfallChoice,
  type MetalInput,
  type Snapshot,
  type SnapshotEvent,
  type SnapshotInputs,
  type Waterfall,
} from './model.js';

const HUNDRED = amount('100');
const ZERO = amount('0');
const ONE = amount('1');

/** A start or end event that cannot be used for a waterfall. */
export class WaterfallChoiceError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'WaterfallChoiceError';
  }
}

interface Row {
  id: string;
  contractId: string;
  event: SnapshotEvent;
  label: string;
  objectType: string;
  objectId: string;
  eventDate: string;
  currency: string;
  metalValue: string;
  nonMetalValue: string;
  totalValue: string;
  inputs: unknown;
  systemDate: string;
  postingDate: string;
}

/** The snapshots of a contract, in the order their events were recorded. Empty for another organisation. */
export async function listSnapshots(tenant: Tenant, contractId: string): Promise<Snapshot[]> {
  const rows = await tenant.db.query<Row>(
    `SELECT id, contract_id AS "contractId", event_type AS event, label, object_type AS "objectType",
            object_id AS "objectId", event_date AS "eventDate", currency,
            metal_value::text AS "metalValue", non_metal_value::text AS "nonMetalValue",
            total_value::text AS "totalValue", inputs, system_date AS "systemDate",
            posting_date AS "postingDate"
       FROM value_snapshots WHERE organisation_id = $1 AND contract_id = $2 ORDER BY seq`,
    [tenant.organisationId, contractId]
  );
  return rows.map((r) => ({
    ...r,
    inputs: (typeof r.inputs === 'string' ? JSON.parse(r.inputs) : r.inputs) as SnapshotInputs,
  }));
}

/**
 * The waterfall between two events of a contract: the start must not be the final invoice and the
 * end must come after the start. Without a choice it runs from Contracting to the Final invoice.
 * Null when the contract is not this organisation's or has no valid pair yet.
 */
export async function getWaterfall(
  tenant: Tenant,
  contractId: string,
  choice: { startId?: string | undefined; endId?: string | undefined } = {}
): Promise<Waterfall | null> {
  const events = await listSnapshots(tenant, contractId);
  const fallback = defaultWaterfallChoice(events);
  const startId = choice.startId ?? fallback?.startId;
  const endId = choice.endId ?? fallback?.endId;
  if (!startId || !endId) return null;
  const error = waterfallChoiceError(events, startId, endId);
  if (error) throw new WaterfallChoiceError(error.includes('end') ? 'end' : 'start', error);
  const start = events.find((e) => e.id === startId);
  const end = events.find((e) => e.id === endId);
  if (!start || !end) return null;
  return { contractId, events, start, end, attribution: attribute(start.inputs, end.inputs) };
}

const round5 = (a: Amount): Amount => roundTo(a, 5);
const round12 = (a: Amount): Amount => roundTo(a, 12);

interface Aggregate {
  nww: Amount;
  ndw: Amount;
  /** Per element: Σ NDW × assay % (kg × %). */
  weighted: Map<string, Amount>;
}

function toInputs(
  agg: Aggregate,
  metals: Omit<MetalInput, 'assayPct'>[],
  terms: Pick<
    SnapshotInputs,
    'charges' | 'fixedCosts' | 'freightReimbursement' | 'otherConditions' | 'sources'
  >,
  penalties = '0'
): SnapshotInputs {
  const h2o = agg.nww.num === 0n ? ZERO : mul(HUNDRED, sub(ONE, div(agg.ndw, agg.nww)));
  return {
    nwwKg: plain(round5(agg.nww)),
    h2oPct: plain(round5(h2o)),
    penalties,
    metals: metals.map((m) => ({
      ...m,
      assayPct: plain(
        round5(agg.ndw.num === 0n ? ZERO : div(agg.weighted.get(m.element) ?? ZERO, agg.ndw))
      ),
    })),
    ...terms,
  };
}

/** Whether the quotational period of the price is complete on the event date (all its prices are published by then). */
function qpIsOver(
  condition: Pick<PricingCondition, 'qpRule' | 'qpN'>,
  qp: QpPrice,
  eventDate: string
): boolean {
  if (qp.to > eventDate) return false;
  if (condition.qpRule === 'first_n_business_days') return qp.count >= (condition.qpN ?? 0);
  if (condition.qpRule === 'spot') return true;
  const [y, m] = qp.from.slice(0, 7).split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${qp.from.slice(0, 7)}-${String(last).padStart(2, '0')}` <= eventDate;
}

/** The inputs of the contract as known now, from its lots and their active quality, else its items. */
async function contractState(
  tenant: Tenant,
  contract: ContractDetail,
  eventDate: string,
  penalties: string
): Promise<{ inputs: SnapshotInputs } | { skipped: string }> {
  if (contract.currency !== 'USD') {
    return { skipped: `Prices are in USD; a ${contract.currency} contract is not valued yet` };
  }
  const symbols = await metalSymbols(tenant);
  const conditions = contract.items.flatMap((i) => finalLines(i.pricing));
  const elements: {
    element: string;
    payablePct: string;
    condition: (typeof conditions)[number];
  }[] = [];
  for (const c of conditions) {
    const element = symbols.get(c.metal);
    if (element && !elements.some((e) => e.element === element)) {
      elements.push({ element, payablePct: c.payablePct, condition: c });
    }
  }

  // A lot the buyer rejected (story 6b1e8e1a) is no part of the contract's value any more.
  const allLots = await listLots(tenant, { contractId: contract.id });
  const lots = allLots.filter((l) => l.rejection?.decision !== 'reject');
  const rejected = allLots.length - lots.length;
  const agg: Aggregate = { nww: ZERO, ndw: ZERO, weighted: new Map() };
  const addPart = (nww: Amount, h2oPct: Amount, assay: (element: string) => Amount) => {
    const ndw = mul(nww, sub(ONE, div(h2oPct, HUNDRED)));
    agg.nww = add(agg.nww, nww);
    agg.ndw = add(agg.ndw, ndw);
    for (const { element } of elements) {
      agg.weighted.set(element, add(agg.weighted.get(element) ?? ZERO, mul(ndw, assay(element))));
    }
  };
  const stages = new Set<string>();
  if (allLots.length > 0) {
    const active = await activeQualityStages(tenant);
    for (const lot of lots) {
      const analyses = (await listAnalyses(tenant, { lotId: lot.id })).filter((a) =>
        active.some((s) => s.id === a.stageId)
      );
      const code = activeStageCode(analyses.map((a) => a.stageCode));
      const chosen = analyses.find((a) => a.stageCode === code);
      stages.add(chosen ? chosen.stageCode : 'lots');
      const nww = amount(lot.nwwKg);
      const moisture = chosen?.elements.find((e) => e.element === 'H2O' && e.basis === 'NWW');
      const h2o = moisture
        ? amount(moisture.percentage)
        : mul(HUNDRED, sub(ONE, div(amount(lot.ndwKg), nww)));
      addPart(nww, h2o, (element) => {
        const analysed = chosen?.elements.find((e) => e.element === element && e.basis === 'NDW');
        const recorded = lot.elements.find((e) => e.element === element);
        const typical = contract.items
          .flatMap((i) => i.quality)
          .find((q) => q.element === element && q.basis === 'NDW');
        return amount(analysed?.percentage ?? recorded?.percentage ?? typical?.percentage ?? '0');
      });
    }
  } else {
    stages.add('contract');
    for (const item of contract.items) {
      const nww = convert(amount(item.quantity), item.unit, 'kg');
      const moisture = item.quality.find((q) => q.element === 'H2O' && q.basis === 'NWW');
      addPart(nww, amount(moisture?.percentage ?? '0'), (element) =>
        amount(
          item.quality.find((q) => q.element === element && q.basis === 'NDW')?.percentage ?? '0'
        )
      );
    }
  }

  if (stages.size === 0) stages.add('lots'); // every lot rejected
  const deliveryDate = contract.deliveryDate ?? allLots[allLots.length - 1]?.deliveryDate ?? null;
  const metals: Omit<MetalInput, 'assayPct'>[] = [];
  const unpriced: string[] = [];
  for (const { element, payablePct, condition } of elements) {
    const found = await qpPrice(tenant, condition, {
      kind: 'provisional',
      deliveryDate,
      invoiceDate: eventDate,
    });
    // Only a quotational period that is over by the event date counts as its average; before that the
    // price is the last known one on the event date (what the market says now).
    const qp = found && qpIsOver(condition, found, eventDate) ? found : null;
    const last = qp ? null : await priceOn(tenant, condition.metalReferenceId, eventDate);
    if (!qp && !last) unpriced.push(element);
    metals.push({
      element,
      payablePct,
      priceKg: plain(round12(qp ? qp.priceKg : amount(last?.value ?? '0')), 12),
    });
  }
  const stageText = stages.size === 1 ? ([...stages][0] ?? 'none') : 'mixed';
  const inputs = toInputs(
    agg,
    metals,
    {
      charges: contract.charges.map((c) => ({
        code: c.code,
        amountPerWmt: c.amountPerWmt,
        unitBasis: c.unitBasis,
        direction: c.direction,
        element: c.element,
      })),
      fixedCosts: contract.fixedCosts ?? '0',
      freightReimbursement: contract.freightReimbursement ?? '0',
      otherConditions: (contract.otherConditions ?? []).map((o) => ({
        description: o.description,
        direction: o.direction,
        amount: o.amount,
      })),
      sources: {
        quantity:
          allLots.length === 0
            ? 'contract items'
            : rejected > 0
              ? `lots (${rejected} rejected ${rejected === 1 ? 'lot' : 'lots'} left out)`
              : 'lots',
        quality:
          stageText === 'lots'
            ? 'lots'
            : stageText === 'contract'
              ? 'contract'
              : `${stageText} analysis`,
        price:
          unpriced.length > 0
            ? `provisional QP prices; none published for ${unpriced.join(', ')}`
            : 'provisional QP prices',
      },
    },
    penalties
  );
  return { inputs };
}

/**
 * The other pricing conditions an invoice was calculated with, as one line: the net amount it deducted
 * (negative when the additions were larger). An invoice from before them has 0, so none.
 */
function invoiceOtherConditions(net: string | undefined): SnapshotInputs['otherConditions'] {
  const value = amount(net ?? '0');
  if (value.num === 0n) return [];
  const added = value.num < 0n;
  return [
    {
      description: 'Other pricing conditions',
      direction: added ? 'add' : 'deduct',
      amount: plain(added ? sub(ZERO, value) : value, 2),
    },
  ];
}

/** The inputs of an invoice: its own weights, assays, payable %, prices and charges. */
function invoiceState(
  invoice: NonNullable<Awaited<ReturnType<typeof getInvoice>>>
): SnapshotInputs {
  const nww = amount(invoice.nwwKg);
  const ndw = amount(invoice.ndwKg);
  const agg: Aggregate = { nww, ndw, weighted: new Map() };
  const metals: Omit<MetalInput, 'assayPct'>[] = [];
  for (const line of invoice.lines) {
    agg.weighted.set(line.element, mul(ndw, amount(line.assayPct)));
    metals.push({
      element: line.element,
      payablePct: line.payablePct,
      priceKg: plain(round12(div(amount(line.metalPrice), amount('1000'))), 12),
    });
  }
  const label = `invoice ${invoice.number}`;
  return toInputs(agg, metals, {
    charges: invoice.charges.map((c) => ({
      code: c.code,
      amountPerWmt: c.amountPerWmt,
      unitBasis: c.unitBasis,
      direction: c.direction,
      element: c.element,
    })),
    fixedCosts: invoice.fixedCosts,
    freightReimbursement: invoice.freightReimbursement,
    otherConditions: invoiceOtherConditions(invoice.otherConditionsTotal),
    sources: { quantity: label, quality: label, price: label },
  });
}

export interface SnapshotEventInput {
  event: SnapshotEvent;
  /** The id of what happened: the contract, lot, analysis, invoice or price (or reference). */
  objectId: string;
  /** What `objectId` is: contract, lot, analysis, invoice, price or metal_reference. */
  objectType: string;
  /** The posting date of the event. */
  eventDate: string;
  /** Shown after the event name, e.g. "lot 1-1" or "PI000001". Left out: the event name alone. */
  detail?: string;
}

/**
 * Store the value snapshot of a contract for an event, with provenance of its three figures in the
 * same batch. Returns the snapshot id, or null when the contract is not this organisation's or
 * cannot be valued (not USD, invoice missing).
 */
export async function recordSnapshot(
  tenant: Tenant,
  contractId: string,
  ev: SnapshotEventInput
): Promise<string | null> {
  const contract = await getContract(tenant, contractId);
  if (!contract) return null;
  let inputs: SnapshotInputs;
  let penaltyAudit: Statement[] = [];
  let detail = ev.detail;
  if (ev.event === 'provisional_invoice' || ev.event === 'final_invoice') {
    const invoice = await getInvoice(tenant, ev.objectId);
    if (!invoice || invoice.contractId !== contract.id) return null;
    inputs = invoiceState(invoice);
    detail = detail ?? invoice.number;
  } else {
    // Impurity penalties (story 6b1e8e41): the applied amount of every lot and of every delivery without
    // lots (final once a final analysis exists, else provisional) is deducted, and a changed result is
    // audited as `penalty.recalculated` in the snapshot's batch. No read at all without a schedule.
    const penalty = contract.penalties?.length
      ? await readContractPenalty(tenant, contract.id)
      : null;
    penaltyAudit = penalty
      ? await penaltyAuditStatements(
          tenant,
          contract.id,
          penalty,
          `${snapshotEventLabels[ev.event]}${ev.detail ? ` ${ev.detail}` : ''}`
        )
      : [];
    const state = await contractState(
      tenant,
      contract,
      ev.eventDate,
      penalty && penalty.currency === contract.currency ? penalty.totals.applied : '0'
    );
    if ('skipped' in state) {
      createLogger('warn').warn('Value snapshot skipped', {
        contractId,
        event: ev.event,
        reason: state.skipped,
      });
      if (penaltyAudit.length > 0) await tenant.db.batch(penaltyAudit);
      return null;
    }
    inputs = state.inputs;
    detail = detail ?? (ev.event === 'contracting' ? contract.number : undefined);
  }
  const value = snapshotValue(inputs);
  const id = newId('vsn');
  const label = detail
    ? `${snapshotEventLabels[ev.event]} ${detail}`
    : snapshotEventLabels[ev.event];
  const trigger = snapshotEventTriggers[ev.event];
  const formula =
    'NDW × assay % × payable % × price per kg, less charges and fixed costs, less or plus other pricing conditions, plus freight, less impurity penalties';
  const provInputs = [
    { name: 'NWW', value: inputs.nwwKg, source: `kg, ${inputs.sources.quantity}` },
    { name: 'moisture %', value: inputs.h2oPct, source: inputs.sources.quality },
    ...inputs.metals.flatMap((m) => [
      { name: `${m.element} assay %`, value: m.assayPct },
      { name: `${m.element} payable %`, value: m.payablePct },
      {
        name: `${m.element} price`,
        value: m.priceKg,
        source: `USD per kg, ${inputs.sources.price}`,
      },
    ]),
    ...inputs.charges.map((c) => ({
      name: `${c.code} ${chargeBasisText(c)}`,
      value: c.amountPerWmt,
    })),
    { name: 'fixed costs', value: inputs.fixedCosts },
    ...(inputs.otherConditions ?? []).map((o) => ({
      name: o.description.slice(0, 60),
      value: `${o.direction === 'add' ? '+' : '−'}${o.amount}`,
      source: 'other pricing condition',
    })),
    { name: 'freight reimbursement', value: inputs.freightReimbursement },
    ...(inputs.penalties !== '0'
      ? [
          {
            name: 'impurity penalties',
            value: inputs.penalties,
            source: 'final where a final analysis exists, else provisional',
          },
        ]
      : []),
  ].slice(0, 30);
  const statements: Statement[] = [
    sql(
      `INSERT INTO value_snapshots (id, organisation_id, contract_id, event_type, object_type, object_id,
                                    label, event_date, currency, metal_value, non_metal_value, total_value,
                                    inputs, posting_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      id,
      tenant.organisationId,
      contract.id,
      ev.event,
      ev.objectType,
      ev.objectId,
      label,
      ev.eventDate,
      contract.currency,
      value.metalValue,
      value.nonMetalValue,
      value.totalValue,
      JSON.stringify(inputs),
      ev.eventDate,
      tenant.userId
    ),
  ];
  for (const [field, figure, fieldFormula] of [
    ['metalValue', value.metalValue, 'Σ NDW × assay % × payable % × price per kg'],
    [
      'nonMetalValue',
      value.nonMetalValue,
      '− charges (each by its unit basis: WMT, DMT or payable lb) − fixed costs + freight − penalties',
    ],
    ['totalValue', value.totalValue, 'metal value + non-metal value'],
  ] as const) {
    statements.push(
      provenanceStatement(tenant, {
        objectType: 'value_snapshot',
        objectId: id,
        field,
        value: figure,
        trigger,
        mode: 'automatic',
        formula: field === 'totalValue' ? fieldFormula : formula,
        inputs:
          field === 'totalValue'
            ? [
                { name: 'metal value', value: value.metalValue },
                { name: 'non-metal value', value: value.nonMetalValue },
              ]
            : provInputs,
      })
    );
  }
  statements.push(
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'snapshot.recorded',
      objectType: 'value_snapshot',
      objectId: id,
      details: { contractId: contract.id, event: ev.event },
    }),
    ...penaltyAudit
  );
  await tenant.db.batch(statements);
  return id;
}

/** `recordSnapshot` for a write path: never throws, an error is logged. */
export async function snapshotAfter(
  tenant: Tenant,
  contractId: string,
  ev: SnapshotEventInput
): Promise<void> {
  try {
    await recordSnapshot(tenant, contractId, ev);
  } catch (error) {
    reportNotice(
      tenant,
      { title: 'Contract value (waterfall) not updated', reason: errorMessage(error) },
      { message: 'Value snapshot failed', fields: { contractId, event: ev.event } }
    );
  }
}

/**
 * A market update: after prices of these references were stored, every open contract priced on
 * them (and not yet finally invoiced) gets a snapshot at the new prices. Never throws.
 */
export async function snapshotAfterPrices(
  tenant: Tenant,
  referenceIds: string[],
  eventDate: string,
  objectId: string
): Promise<void> {
  if (referenceIds.length === 0) return;
  try {
    const contracts = await tenant.db.query<{ id: string }>(
      `SELECT DISTINCT c.id FROM contracts c
         JOIN contract_items i ON i.contract_id = c.id
         JOIN contract_pricing_conditions p ON p.item_id = i.id
        WHERE c.organisation_id = $1 AND c.status = 'open' AND p.metal_reference_id = ANY($2::text[])
          AND EXISTS (SELECT 1 FROM value_snapshots s WHERE s.organisation_id = c.organisation_id AND s.contract_id = c.id)
          AND NOT EXISTS (SELECT 1 FROM value_snapshots s WHERE s.organisation_id = c.organisation_id
                            AND s.contract_id = c.id AND s.event_type = 'final_invoice')`,
      [tenant.organisationId, referenceIds]
    );
    for (const { id } of contracts) {
      await snapshotAfter(tenant, id, {
        event: 'market_update',
        objectType:
          referenceIds.length === 1 && objectId.startsWith('prc_') ? 'price' : 'metal_reference',
        objectId,
        eventDate,
        detail: eventDate,
      });
    }
  } catch (error) {
    reportNotice(
      tenant,
      { title: 'Contract values not updated for the new prices', reason: errorMessage(error) },
      { message: 'Market update snapshots failed', fields: { referenceIds, eventDate } }
    );
  }
}
