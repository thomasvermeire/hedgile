/**
 * Hedging lines of a saved contract: the hook the contracts module calls after it writes a contract
 * (and when lots arrive). It reads the contract's pricing lines (`pricing_lines`), works out the contained
 * metal of each from the item's quality, and hands them to `generatePricingLines`. Idempotent: a pricing
 * line whose QP and quantity did not change keeps its hedging lines.
 */
import { type QpEvent } from '../contracts/contracts.js';
import { bestEventDate } from './event-date.js';
import type { Tenant } from '../tenancy/tenant.js';
import { createLogger } from '../utils/logger.js';
import { add, amount, div, sub, toDecimalString } from '../units/decimal.js';
import { convert, type Unit } from '../units/units.js';
import { generatePricingLines, type GenerationOptions } from './hedging.server.js';
import type { PricingInput } from './input.js';
import { basisFormula, containedMetalKg, type QuantityBasis } from './quantity-basis.js';

export interface SyncResult {
  /** Pricing lines that now have hedging lines for their final QP. */
  generated: string[];
  /** Pricing lines that could not be split yet, with why (no quality for the metal, no calendar, ...). */
  skipped: Array<{ pricingLineId: string; reason: string }>;
}

interface LineRow {
  id: string;
  itemId: string;
  metal: string;
  quantity: string;
  unit: Unit;
  qpEvent: QpEvent | null;
  qpRule: string;
  basis: QuantityBasis | null;
  basisElement: string | null;
}

interface QualityRow {
  element: string;
  percentage: string;
  basis: 'NWW' | 'NDW';
}

const fraction = (percent: string) => div(amount(percent), amount('100'));

/**
 * Creates or refreshes the hedging lines of every pricing line of a contract. The QP counts from the
 * contract's delivery date (its start date when it has none). Contained metal (100 %, see quantity-basis.ts)
 * comes from the item's quantity basis and quality; neither the payable % nor the provisional % is applied. When the item has lots, each lot
 * keeps its own lines with the metal kg of its analysis, and what no lot holds yet stays without a lot.
 * Every metal has a final and a provisional pricing line; both get their QP dates and contained metal, only
 * the final one gets hedging lines (`generatePricingLines` decides by the line's kind). A line whose QP month
 * follows an event (`qp_event`) counts from that event's confirmed date, or while it is not recorded from
 * its best estimate (`bestEventDate`) and is then marked estimated: nothing is skipped for that reason.
 * A lot's delivery date confirms a delivery QP, but only estimates a title transfer that is not recorded.
 * Deliveries spread over several months: for an event-dependent QP each lot's share of the metal counts
 * from the lot's own delivery date (its delivery's date when the lot has none), so every delivery has its
 * own QP month and quote-day lines; what the lots do not hold yet stays on the contract-level date. A
 * change of any of these dates rebuilds the affected lines (see `planFinalQp`).
 */
export async function syncHedgingLines(
  tenant: Tenant,
  contractId: string,
  options: GenerationOptions = {}
): Promise<SyncResult> {
  const org = tenant.organisationId;
  const contract = await tenant.db.first<{
    startDate: string;
    deliveryDate: string | null;
    holdingTitleDate: string | null;
    expectedDeliveryMonth: string | null;
  }>(
    `SELECT start_date AS "startDate", delivery_date AS "deliveryDate",
            holding_title_date AS "holdingTitleDate",
            expected_delivery_month AS "expectedDeliveryMonth" FROM contracts
      WHERE organisation_id = $1 AND id = $2`,
    [org, contractId]
  );
  const result: SyncResult = { generated: [], skipped: [] };
  if (!contract) return result;
  const eventDate = contract.deliveryDate ?? contract.startDate;
  const lines = await tenant.db.query<LineRow>(
    `SELECT l.id, l.item_id AS "itemId", l.metal, trim_scale(l.quantity)::text AS quantity, l.unit,
            l.qp_event AS "qpEvent", l.qp_rule AS "qpRule", i.quantity_basis AS basis,
            i.quantity_basis_element AS "basisElement"
       FROM pricing_lines l JOIN contract_items i ON i.id = l.item_id
      WHERE l.organisation_id = $1 AND l.contract_id = $2 ORDER BY i.line_no, l.metal, l.kind`,
    [org, contractId]
  );
  for (const line of lines) {
    try {
      let lineEventDate = eventDate;
      let estimated = false;
      let perDelivery = false;
      let lotDatesEstimated = false;
      // An event-dependent QP of a metal line that is not fixed by the contract: the confirmed event date
      // when the contract has it, else the best estimate (see event-date.ts); it is never skipped.
      if (line.qpEvent && line.qpRule !== 'fixed_month') {
        const best = bestEventDate(line.qpEvent, contract);
        lineEventDate = best.date;
        estimated = !best.confirmed;
        // Deliveries each carry their own date: unless the contract holds the confirmed date of THIS
        // event (title transfer is one date per contract), a delivery's share counts from its own date.
        perDelivery = !(line.qpEvent === 'holding_title_certificate' && contract.holdingTitleDate);
        // A delivery's date confirms a delivery QP; for a title transfer that is not recorded it is only
        // the best estimate, so those lots' lines stay estimated (never Fixed) too.
        lotDatesEstimated = line.qpEvent === 'holding_title_certificate' && estimated;
      }
      const input = await inputFor(tenant, line, lineEventDate, estimated, {
        eventDriven: Boolean(line.qpEvent && line.qpRule !== 'fixed_month'),
        perDelivery,
        lotDatesEstimated,
      });
      if (typeof input === 'string') {
        result.skipped.push({ pricingLineId: line.id, reason: input });
        continue;
      }
      await generatePricingLines(tenant, [input], options);
      result.generated.push(line.id);
    } catch (error) {
      result.skipped.push({
        pricingLineId: line.id,
        reason: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
  return result;
}

/**
 * Saving a contract (or booking a lot) creates or refreshes the hedging lines of its pricing lines. A
 * pricing line that cannot be split yet (no calendar, no quality for its metal) is logged and left without
 * hedging lines: the contract itself is saved, and the next save tries again.
 */
export async function hedgeContract(
  tenant: Tenant,
  contractId: string,
  options: GenerationOptions = {}
): Promise<void> {
  const { skipped } = await syncHedgingLines(tenant, contractId, options);
  for (const s of skipped) {
    createLogger('warn').warn('Pricing line without hedging lines', { contractId, ...s });
  }
}

/** The engine input of one pricing line, or the reason it cannot be built yet. */
async function inputFor(
  tenant: Tenant,
  line: LineRow,
  eventDate: string,
  qpEstimated: boolean,
  event: { eventDriven: boolean; perDelivery: boolean; lotDatesEstimated: boolean }
): Promise<PricingInput | string> {
  const org = tenant.organisationId;
  const metal = await tenant.db.first<{ symbol: string }>(
    'SELECT symbol FROM metals WHERE organisation_id = $1 AND lower(name) = lower($2)',
    [org, line.metal]
  );
  if (!metal) return `${line.metal} is not a metal of this organisation`;
  const quality = await tenant.db.query<QualityRow>(
    `SELECT element, trim_scale(percentage)::text AS percentage, basis FROM contract_item_quality
      WHERE organisation_id = $1 AND item_id = $2`,
    [org, line.itemId]
  );
  const element = quality.find((q) => q.element.toLowerCase() === metal.symbol.toLowerCase());
  // A contained-metal item states its element directly, so the metal itself may be missing from the
  // typical analysis only when it is that element.
  const statesElement =
    line.basis === 'contained_metal' &&
    line.basisElement?.toLowerCase() === metal.symbol.toLowerCase();
  if (!element && !statesElement) return `The item has no ${metal.symbol} in its quality`;
  const water = quality.find((q) => q.element === 'H2O');
  const basisQuality =
    line.basis === 'contained_metal' && !statesElement
      ? quality.find((q) => q.element.toLowerCase() === line.basisElement?.toLowerCase())
      : undefined;

  const quantityKgProduct = convert(amount(line.quantity), line.unit, 'kg');
  const quantityKgMetal = containedMetalKg({
    quantityKg: quantityKgProduct,
    basis: line.basis,
    basisElement: line.basisElement,
    element: metal.symbol,
    waterPct: fraction(water?.percentage ?? '0'),
    metalPct: fraction(element?.percentage ?? '0'),
    metalBasis: element?.basis ?? 'NDW',
    basisElementPct: basisQuality ? fraction(basisQuality.percentage) : null,
    basisElementBasis: basisQuality?.basis ?? null,
  });
  if (quantityKgMetal === null)
    return `The item has no ${line.basisElement ?? 'basis element'} in its quality to derive ${metal.symbol} from`;
  if (!/[1-9]/.test(quantityKgMetal)) return `The contained ${metal.symbol} is zero`;

  const lots = await tenant.db.query<{
    lotId: string;
    kg: string;
    deliveryId: string;
    lotDate: string;
  }>(
    `SELECT l.id AS "lotId", trim_scale(le.kg)::text AS kg, d.id AS "deliveryId",
            COALESCE(l.delivery_date, d.delivery_date) AS "lotDate"
       FROM lots l
       JOIN deliveries d ON d.id = l.delivery_id AND d.organisation_id = l.organisation_id
       JOIN call_offs co ON co.id = d.call_off_id AND co.organisation_id = l.organisation_id
       JOIN lot_elements le ON le.lot_id = l.id AND le.organisation_id = l.organisation_id AND le.element = $3
      WHERE l.organisation_id = $1 AND co.item_id = $2 AND le.kg > 0
      ORDER BY l.number`,
    [org, line.itemId, metal.symbol]
  );
  // Lots drive as before. Only with a quantity basis do lots that add up to more than the contract's
  // contained metal set the total; without one nothing changes.
  const inLots = lots.reduce((sum, l) => add(sum, amount(l.kg)), amount('0'));
  const total =
    line.basis && sub(inLots, amount(quantityKgMetal)).num > 0n
      ? toDecimalString(inLots, 5)
      : quantityKgMetal;
  return {
    pricingLineId: line.id,
    quantityKgMetal: total,
    eventDate,
    qpEstimated,
    eventDriven: event.eventDriven,
    ...(lots.length > 0
      ? {
          lots: lots.map((l) => ({
            lotId: l.lotId,
            quantityKgMetal: l.kg,
            deliveryId: l.deliveryId,
            ...(event.perDelivery
              ? {
                  eventDate: l.lotDate,
                  ...(event.lotDatesEstimated ? { eventEstimated: true } : {}),
                }
              : {}),
          })),
        }
      : {}),
    quantityBasis: {
      formula: basisFormula(line.basis, basisQuality ? line.basisElement : null),
      inputs: [
        {
          name: line.basis
            ? `quantity (kg of ${basisLabel(line.basis, line.basisElement)})`
            : 'quantity (kg)',
          value: toDecimalString(quantityKgProduct, 5),
        },
        ...(line.basis === 'contained_metal'
          ? []
          : [{ name: 'H2O% (on NWW)', value: water?.percentage ?? '0' }]),
        ...(element
          ? [{ name: `${metal.symbol}% (on ${element.basis})`, value: element.percentage }]
          : []),
        ...(basisQuality
          ? [
              {
                name: `${basisQuality.element}% (on ${basisQuality.basis})`,
                value: basisQuality.percentage,
              },
            ]
          : []),
        ...(line.basis ? [{ name: 'quantity basis', value: line.basis }] : []),
      ],
    },
  };
}

const basisLabel = (basis: QuantityBasis, element: string | null): string =>
  basis === 'wet_product'
    ? 'wet product'
    : basis === 'dry_product'
      ? 'dry product'
      : `contained ${element ?? 'metal'}`;
