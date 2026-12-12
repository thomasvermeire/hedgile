import { otherConditionsDeducted } from '../contracts/other-conditions.js';
import { getContract } from '../contracts/contracts.server.js';
import type { PricingCondition, QualityLine } from '../contracts/contracts.js';
import { pricingLineFor, qpRuleText } from '../contracts/contracts.js';
import {
  getCallOff,
  getContractTotals,
  getDelivery,
  getDeliveryTotals,
  listLots,
} from '../deliveries/deliveries.server.js';
import type { Lot, Totals } from '../deliveries/deliveries.js';
import {
  chargeAmount,
  chargeBasisText,
  signedUnitCost,
  sumCharges,
  type ChargeTerms,
} from '../contracts/charges.js';

/** A charge's unit cost as the match shows it: "80" deducted, "+10" added. */
const chargeCostText = (c: Pick<ChargeTerms, 'amountPerWmt' | 'direction'>): string =>
  c.direction === 'add' ? `+${c.amountPerWmt}` : c.amountPerWmt;
import { getInvoice } from '../invoices/invoices.server.js';
import { listAnalyses } from '../quality/analysis.server.js';
import { activeStageCode } from '../quality/analysis.js';
import { activeQualityStages } from '../quality/stages.server.js';
import { PRICE_PLACES, kgToUnitAmount, priceUnitLabel } from '../prices/price-units.js';
import type { Tenant } from '../tenancy/tenant.js';
import { threeWayMatchTolerance } from '../parameters/parameters.server.js';
import {
  add,
  amount,
  div,
  mul,
  roundTo,
  roundValue,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal.js';
import { convert, type Unit } from '../units/units.js';
import { deviationText, exceeds, toleranceAmount } from './deviation.js';
import { metalSymbols } from './metals.server.js';
import { qpPrice, type QpPrice } from './qp.server.js';
import type { MatchRow, MatchStatus, ThreeWayMatch } from './three-way.js';

const HUNDRED = amount('100');
const THOUSAND = amount('1000');
const ZERO = amount('0');

/** Plain decimal text of an exact amount, rounded once to `places`, trailing zeros trimmed. */
function show(a: Amount | null, places = 5): string | null {
  if (a === null) return null;
  const text = toDecimalString(roundTo(a, places), places);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

const unitOfBasis = (basis: string | undefined): string =>
  basis === 'dmt' ? 'DMT' : basis === 'payable_lb' ? 'lb' : 'WMT';

/** Metals are shown in tonnes; cobalt in pounds, as it is traded. */
const elementUnit = (symbol: string): Unit => (symbol === 'Co' ? 'lb' : 'mt');

interface Quality {
  /** Weighted (by NDW) assay % per element over the lots in scope. */
  assay: Map<string, Amount>;
  stage: string;
}

/**
 * The assay of the delivery's lots: per lot its analysis of the winning stage (FA, else PA, else TA;
 * a provisional invoice never uses FA), else the percentage recorded on the lot; weighted by NDW.
 */
async function qualityOf(
  tenant: Tenant,
  lots: Lot[],
  kind: 'provisional' | 'final'
): Promise<Quality> {
  const active = await activeQualityStages(tenant);
  const sums = new Map<string, { weighted: Amount; ndw: Amount }>();
  const stages = new Set<string>();
  for (const lot of lots) {
    const analyses = (await listAnalyses(tenant, { lotId: lot.id })).filter(
      (a) => active.some((s) => s.id === a.stageId) && (kind === 'final' || a.stageCode !== 'FA')
    );
    const code = activeStageCode(analyses.map((a) => a.stageCode));
    const chosen = analyses.find((a) => a.stageCode === code);
    stages.add(chosen ? chosen.stageCode : 'lots');
    const lines = chosen
      ? chosen.elements.filter((e) => e.basis === 'NDW')
      : lot.elements.map((e) => ({ element: e.element, percentage: e.percentage }));
    for (const line of lines) {
      const ndw = amount(lot.ndwKg);
      const entry = sums.get(line.element) ?? { weighted: ZERO, ndw: ZERO };
      sums.set(line.element, {
        weighted: add(entry.weighted, mul(ndw, amount(line.percentage))),
        ndw: add(entry.ndw, ndw),
      });
    }
  }
  const assay = new Map<string, Amount>();
  for (const [element, { weighted, ndw }] of sums) {
    if (ndw.num !== 0n) assay.set(element, div(weighted, ndw));
  }
  return { assay, stage: stages.size === 1 ? ([...stages][0] ?? 'none') : 'mixed' };
}

/** The NDW-weighted percentage per element of the metal content recorded on the lots themselves. */
function lotContentAssay(lots: Lot[]): Map<string, Amount> {
  const sums = new Map<string, { weighted: Amount; ndw: Amount }>();
  for (const lot of lots) {
    const ndw = amount(lot.ndwKg);
    for (const e of lot.elements) {
      const entry = sums.get(e.element) ?? { weighted: ZERO, ndw: ZERO };
      sums.set(e.element, {
        weighted: add(entry.weighted, mul(ndw, amount(e.percentage))),
        ndw: add(entry.ndw, ndw),
      });
    }
  }
  const assay = new Map<string, Amount>();
  for (const [element, { weighted, ndw }] of sums) {
    if (ndw.num !== 0n) assay.set(element, div(weighted, ndw));
  }
  return assay;
}

function status(
  expected: Amount | null,
  actual: Amount | null,
  tolerance: Amount
): { status: MatchStatus; deviationPct: string | null } {
  if (expected === null || actual === null) return { status: 'not_comparable', deviationPct: null };
  return {
    status: exceeds(expected, actual, tolerance) ? 'flagged' : 'ok',
    deviationPct: deviationText(expected, actual),
  };
}

/**
 * The three-way match of an invoice: its figures side by side with the contract, the delivery (its
 * lots) and the quality (analysis), each compared with the system's own figure, and the invoice
 * recalculated from those figures (and, for the prices, from the quotational-period prices of the
 * contract's pricing conditions). Every row shows its deviation in %; a row is flagged only when
 * the deviation is strictly more than the tolerance in Settings. Reads only; null when the invoice
 * is not this organisation's. `tolerancePct` overrides the Settings value (previews, tests).
 */
export async function threeWayMatch(
  tenant: Tenant,
  invoiceId: string,
  options: { tolerancePct?: number } = {}
): Promise<ThreeWayMatch | null> {
  const invoice = await getInvoice(tenant, invoiceId);
  if (!invoice) return null;
  const contract = await getContract(tenant, invoice.contractId);
  if (!contract) return null;
  const tolerancePct =
    options.tolerancePct === undefined
      ? await threeWayMatchTolerance(tenant)
      : options.tolerancePct;
  const tolerance = toleranceAmount(tolerancePct);

  const delivery = invoice.deliveryId ? await getDelivery(tenant, invoice.deliveryId) : null;
  const callOff = delivery ? await getCallOff(tenant, delivery.callOffId) : null;
  const totals: Totals = delivery
    ? await getDeliveryTotals(tenant, delivery.id)
    : await getContractTotals(tenant, contract.id);
  const lots = await listLots(tenant, {
    contractId: contract.id,
    ...(delivery ? { deliveryId: delivery.id } : {}),
  });
  const quality = await qualityOf(tenant, lots, invoice.kind);
  const symbols = await metalSymbols(tenant);
  const units = await tenant.db.query<{ id: string; unit: Unit }>(
    'SELECT id, price_unit AS unit FROM metal_references WHERE organisation_id = $1',
    [tenant.organisationId]
  );

  const item = contract.items.find((i) => i.id === callOff?.itemId);
  // The pricing line of a metal for this invoice: a provisional invoice uses the metal's provisional
  // line when the contract has one, else its final line; a final invoice uses the final line only.
  const conditionOf = (element: string): PricingCondition | undefined => {
    const lineOf = (conditions: PricingCondition[]) => {
      const metal = conditions.find((c) => symbols.get(c.metal) === element)?.metal;
      return metal === undefined ? undefined : pricingLineFor(conditions, metal, invoice.kind);
    };
    return lineOf(item?.pricing ?? []) ?? lineOf(contract.items.flatMap((i) => i.pricing));
  };
  const contractQualityOf = (element: string): QualityLine | undefined =>
    (item ?? contract.items[0])?.quality.find((q) => q.element === element);

  const rows: MatchRow[] = [];
  const row = (
    r: Omit<MatchRow, 'status' | 'deviationPct' | 'expected'> & {
      expected: Amount | null;
      actual: Amount | null;
      places?: number;
      /** How the expected figure reads, when not its number (a charge: "80", "+10"). */
      expectedText?: string | null;
    }
  ): void => {
    const { expected, actual, places, expectedText, ...rest } = r;
    rows.push({
      ...rest,
      expected: expectedText !== undefined ? expectedText : show(expected, places),
      invoice: rest.invoice ?? show(actual, places),
      ...status(expected, actual, tolerance),
    });
  };
  const blank = { contract: null, delivery: null, analysis: null, invoice: null };

  // ---- Quantity
  const kgTo = (kg: Amount, unit: Unit) => convert(kg, 'kg', unit);
  const nwwDelivery = amount(totals.nwwKg);
  const ndwDelivery = amount(totals.ndwKg);
  row({
    ...blank,
    key: 'nww',
    group: 'quantity',
    label: 'Wet weight (NWW)',
    unit: 'mt',
    contract: callOff
      ? show(kgTo(convert(amount(callOff.quantity), callOff.unit, 'kg'), 'mt'))
      : null,
    delivery: show(kgTo(nwwDelivery, 'mt')),
    expected: kgTo(nwwDelivery, 'mt'),
    expectedSource: 'Lots of the delivery',
    actual: kgTo(amount(invoice.nwwKg), 'mt'),
  });
  row({
    ...blank,
    key: 'ndw',
    group: 'quantity',
    label: 'Dry weight (DMT)',
    unit: 'mt',
    delivery: show(kgTo(ndwDelivery, 'mt')),
    expected: kgTo(ndwDelivery, 'mt'),
    expectedSource: 'Lots of the delivery',
    actual: kgTo(amount(invoice.ndwKg), 'mt'),
  });
  // Water % is derived from the two weights: (NWW - NDW) / NWW x 100, exact.
  const h2oOf = (nww: Amount, ndw: Amount): Amount | null =>
    nww.num === 0n ? null : mul(div(sub(nww, ndw), nww), HUNDRED);
  const h2oDelivery = h2oOf(nwwDelivery, ndwDelivery);
  row({
    ...blank,
    key: 'h2o',
    group: 'quantity',
    label: 'Water (H2O)',
    unit: '%',
    delivery: show(h2oDelivery),
    expected: h2oDelivery,
    expectedSource: 'Lots of the delivery',
    actual: h2oOf(amount(invoice.nwwKg), amount(invoice.ndwKg)),
  });
  for (const line of invoice.lines) {
    const unit = elementUnit(line.element);
    // pounds are shown to 2 decimals, tonnes to 5
    const unitPlaces = unit === 'lb' ? 2 : 5;
    const condition = conditionOf(line.element);
    const received = totals.elements.find((e) => e.element === line.element);
    const share =
      callOff && item
        ? div(
            convert(amount(callOff.quantity), callOff.unit, 'kg'),
            convert(amount(item.quantity), item.unit, 'kg')
          )
        : null;
    row({
      ...blank,
      key: `contained:${line.element}`,
      group: 'quantity',
      label: `Contained ${line.element}`,
      unit,
      contract:
        condition && share
          ? show(
              kgTo(mul(convert(amount(condition.quantity), condition.unit, 'kg'), share), unit),
              unitPlaces
            )
          : null,
      delivery: received ? show(kgTo(amount(received.kg), unit), unitPlaces) : null,
      expected: received ? kgTo(amount(received.kg), unit) : null,
      expectedSource: 'Lots of the delivery',
      actual: kgTo(amount(line.containedKg), unit),
      places: unitPlaces,
    });
  }

  // ---- Quality
  for (const line of invoice.lines) {
    const analysed = quality.assay.get(line.element) ?? null;
    const spec = contractQualityOf(line.element);
    const limits =
      spec && (spec.minPct || spec.maxPct)
        ? `${spec.minPct ?? '–'} to ${spec.maxPct ?? '–'}`
        : (spec?.percentage ?? null);
    row({
      ...blank,
      key: `assay:${line.element}`,
      group: 'quality',
      label: `${line.element} assay`,
      unit: '%',
      contract: limits,
      analysis: show(analysed),
      expected: analysed,
      expectedSource:
        quality.stage === 'lots' ? 'Lots of the delivery' : `${quality.stage} analysis`,
      actual: amount(line.assayPct),
    });
  }

  // The same assays against the metal content recorded on the lots (not the analysis).
  const lotAssay = lotContentAssay(lots);
  for (const line of invoice.lines) {
    const onLots = lotAssay.get(line.element) ?? null;
    row({
      ...blank,
      key: `lotAssay:${line.element}`,
      group: 'quality',
      label: `${line.element} assay vs lot content`,
      unit: '%',
      delivery: show(onLots),
      expected: onLots,
      expectedSource: 'Metal content of the lots (NDW-weighted)',
      actual: amount(line.assayPct),
    });
  }

  // ---- Payable %
  for (const line of invoice.lines) {
    const condition = conditionOf(line.element);
    const expected = condition ? amount(condition.payablePct) : null;
    row({
      ...blank,
      key: `payable:${line.element}`,
      group: 'payable',
      label: `${line.element} payable`,
      unit: '%',
      contract: show(expected),
      expected,
      expectedSource: 'Contract pricing conditions',
      actual: amount(line.payablePct),
    });
  }

  // ---- Prices (the quotational period price of each pricing condition)
  const qps = new Map<string, QpPrice | null>();
  for (const line of invoice.lines) {
    const condition = conditionOf(line.element);
    const refUnit = units.find((u) => u.id === condition?.metalReferenceId)?.unit ?? 'mt';
    // Prices are stored in USD: another invoice currency cannot be recalculated from them.
    const qp =
      condition && invoice.currency === 'USD'
        ? await qpPrice(tenant, condition, {
            // A provisional line is applied as written; the final line stands in for a provisional
            // invoice with the delivery month itself (offset 0).
            kind:
              invoice.kind === 'provisional' && condition.kind === 'final'
                ? 'provisional'
                : 'final',
            deliveryDate: delivery?.deliveryDate ?? contract.deliveryDate,
            invoiceDate: invoice.invoiceDate,
          })
        : null;
    qps.set(line.element, qp);
    row({
      ...blank,
      key: `price:${line.element}`,
      group: 'prices',
      label: `${line.element} price`,
      unit: priceUnitLabel(refUnit),
      contract: condition ? qpRuleText(condition) : null,
      expected: qp ? kgToUnitAmount(qp.priceKg, refUnit) : null,
      expectedSource: qp
        ? `${invoice.kind === 'provisional' ? 'Provisional' : 'Final'}${
            invoice.kind === 'provisional' && condition?.kind === 'provisional' ? ' line' : ''
          } QP ${qp.from} to ${qp.to}`
        : 'No QP price published',
      actual: kgToUnitAmount(div(amount(line.metalPrice), THOUSAND), refUnit),
      places: Math.max(PRICE_PLACES[refUnit], 5),
    });
  }

  // ---- Charges and fixed amounts
  const codes = [
    ...contract.charges.map((c) => c.code),
    ...invoice.charges
      .map((c) => c.code)
      .filter((code) => !contract.charges.some((c) => c.code === code)),
  ];
  for (const code of codes) {
    const onContract = contract.charges.find((c) => c.code === code);
    const onInvoice = invoice.charges.find((c) => c.code === code);
    row({
      ...blank,
      key: `charge:${code}`,
      group: 'charges',
      label: `${code} ${chargeBasisText(onContract ?? onInvoice ?? {})}`,
      unit: `${invoice.currency}/${unitOfBasis((onContract ?? onInvoice)?.unitBasis)}`,
      // compared signed (a deduction is negative), so a charge added on one side and deducted on the
      // other is flagged; shown as the cost, with + when it is added
      contract: onContract ? chargeCostText(onContract) : null,
      expected: amount(onContract ? signedUnitCost(onContract) : '0'),
      expectedText: onContract ? chargeCostText(onContract) : '0',
      expectedSource: 'Contract charges',
      actual: amount(onInvoice ? signedUnitCost(onInvoice) : '0'),
      invoice: onInvoice ? chargeCostText(onInvoice) : null,
    });
  }
  const contractFixed = amount(contract.fixedCosts ?? '0');
  const contractFreight = amount(contract.freightReimbursement ?? '0');
  row({
    ...blank,
    key: 'fixedCosts',
    group: 'charges',
    label: 'Fixed costs',
    unit: invoice.currency,
    contract: contract.fixedCosts,
    expected: contractFixed,
    expectedSource: 'Contract',
    actual: amount(invoice.fixedCosts),
  });
  row({
    ...blank,
    key: 'freightReimbursement',
    group: 'charges',
    label: 'Freight reimbursement',
    unit: invoice.currency,
    contract: contract.freightReimbursement,
    expected: contractFreight,
    expectedSource: 'Contract',
    actual: amount(invoice.freightReimbursement),
  });

  // ---- Amounts: the invoice recalculated from the system's figures
  let metalsTotal: Amount | null = ZERO;
  // Payable kg per element from the system's own figures (lots, analysis, contract payable %).
  const payableKg = new Map<string, Amount>();
  for (const line of invoice.lines) {
    const condition = conditionOf(line.element);
    const assay = quality.assay.get(line.element);
    const qp = qps.get(line.element);
    let expected: Amount | null = null;
    if (condition && assay) {
      const contained = div(mul(ndwDelivery, assay), HUNDRED);
      const payable = div(mul(contained, amount(condition.payablePct)), HUNDRED);
      payableKg.set(line.element, payable);
      if (qp) expected = roundValue(mul(payable, qp.priceKg));
    }
    metalsTotal = expected && metalsTotal ? add(metalsTotal, expected) : null;
    row({
      ...blank,
      key: `amount:${line.element}`,
      group: 'amounts',
      label: `${line.element} metal value`,
      unit: invoice.currency,
      expected,
      expectedSource: 'NDW × assay × payable % × QP price',
      actual: amount(line.amount),
      places: 2,
    });
  }
  // The same charge calculation as the invoice (contracts/charges.ts), on the system's quantities.
  const chargesTotal = sumCharges(
    contract.charges.map((c) => {
      const raw = chargeAmount(c, {
        nwwKg: nwwDelivery,
        ndwKg: ndwDelivery,
        payableKg: (element) => payableKg.get(element) ?? null,
      });
      return raw === null ? null : roundValue(raw);
    })
  );
  // The contract's other pricing conditions (lump sums) act on the total like fixed costs.
  const contractOther = roundValue(otherConditionsDeducted(contract.otherConditions));
  const total =
    metalsTotal && chargesTotal
      ? sub(sub(sub(metalsTotal, chargesTotal), contractFixed), contractOther)
      : null;
  const totalWithFreight = total ? roundValue(add(total, contractFreight)) : null;
  let due: Amount | null = null;
  if (totalWithFreight) {
    due =
      invoice.kind === 'final'
        ? roundValue(sub(totalWithFreight, amount(invoice.provisionalPaid)))
        : roundValue(div(mul(totalWithFreight, amount(contract.provisionalPct)), HUNDRED));
  }
  const amounts: [string, string, Amount | null, string][] = [
    ['metalsTotal', 'Metals total', metalsTotal, invoice.metalsTotal],
    ['chargesTotal', 'Charges total', chargesTotal, invoice.chargesTotal],
    ['total', 'Invoice total', totalWithFreight, invoice.total],
    ['amountDue', 'Amount due', due, invoice.amountDue],
  ];
  for (const [key, label, expected, actual] of amounts) {
    row({
      ...blank,
      key,
      group: 'amounts',
      label,
      unit: invoice.currency,
      expected,
      expectedSource:
        key === 'amountDue' && invoice.kind === 'final'
          ? 'Total less provisional invoices paid'
          : 'Recalculated by Hedgile',
      actual: amount(actual),
      places: 2,
    });
  }

  // ---- Terms
  const termRow = (
    key: string,
    label: string,
    unit: string,
    expected: string,
    actual: string,
    source: string
  ): void => {
    rows.push({
      ...blank,
      key,
      group: 'terms',
      label,
      unit,
      contract: expected,
      invoice: actual,
      expected,
      expectedSource: source,
      deviationPct: null,
      status: expected === actual ? 'ok' : 'flagged',
    });
  };
  termRow('currency', 'Currency', '', contract.currency, invoice.currency, 'Contract');
  if (invoice.kind === 'provisional') {
    row({
      ...blank,
      key: 'invoicedPct',
      group: 'terms',
      label: 'Invoiced %',
      unit: '%',
      contract: show(amount(contract.provisionalPct)),
      expected: amount(contract.provisionalPct),
      expectedSource: 'Contract provisional %',
      actual: amount(invoice.invoicedPct),
    });
  }

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    kind: invoice.kind,
    contractId: contract.id,
    contractNumber: contract.number,
    deliveryId: invoice.deliveryId,
    deliveryNumber: invoice.deliveryNumber,
    tolerancePct,
    qualityStage: quality.stage,
    rows,
    flagged: rows.filter((r) => r.status === 'flagged').length,
    notComparable: rows.filter((r) => r.status === 'not_comparable').length,
  };
}
