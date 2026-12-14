/**
 * Recalculate an invoice from its own inputs (story 6b1d7e73; browser-safe, pure). An internal check of the
 * vendor's arithmetic, separate from the three-way match with the contract: every derived figure the
 * invoice prints is worked out again from the figures it prints, and printed and recalculated are shown
 * side by side with the difference.
 *
 * Inputs (as printed): the weight lines, H2O %, the grades, the unit prices, the payable %, the charge
 * rates and the provisional %. Derived figures and their formulas:
 *   WMT                = Σ wet weight of the weight lines
 *   DMT                = WMT x (1 - H2O %)
 *   contained metal    = DMT x grade %, in t, converted to the printed unit (lb: 2,204.62262 lb/t)
 *   payable amount     = contained (in the price unit) x unit price x payable %
 *   charge amount      = basis quantity (WMT / DMT / payable lb) x rate, negative when deducted
 *   penalty deduction  = the penalty engine's provisional or final amount (contracts with a schedule)
 *   total value        = Σ payable amounts + Σ charge amounts (signed) + penalty deduction
 *   provisional amount = total value x provisional %
 *
 * Chaining: each figure is recalculated from the PRINTED values of the figures it depends on (the payable
 * amount uses the printed contained quantity, the total the printed line amounts, the provisional amount
 * the printed total), so its difference is only its own arithmetic. Where an upstream figure is not printed
 * (a penalty the invoice does not deduct: its printed value reads 0.00 and the total deducts the engine's
 * amount) the recalculated one is used. A figure whose own arithmetic is
 * right but which is calculated from a figure that differs is marked `affected`: one wrong figure
 * highlights itself (`difference`) and everything that depends on it (`affected`), nothing else.
 *
 * Rounding: weights 5 decimals, amounts 2 decimals per line (the organisation's rounding rules, default 5
 * and 2 half up); a difference within the tolerance (Settings > Parameters: amounts an absolute amount,
 * default 0.01; quantities relative, default 0.001 %) counts as a match; strictly beyond it is highlighted.
 */
import type { ContractPenalties, PenaltyStage } from '../contracts/penalty-engine.js';
import {
  add,
  amount,
  DEFAULT_ROUNDING,
  div,
  mul,
  roundQuantity,
  roundValue,
  sub,
  toDecimalString,
  type Amount,
  type RoundingRules,
} from '../units/decimal.js';
import { convert, type Unit } from '../units/units.js';
import type { InvoiceKind, PrintedInvoice } from './invoices.js';

/**
 * `match`: within the tolerance; `difference`: its own arithmetic is beyond the tolerance; `affected`: its
 * own arithmetic is right but a figure it is calculated from differs; `not_calculable`: an input is
 * missing or not understood; `not_printed`: nothing printed to compare with; `later`: a charge the invoice
 * leaves to the final invoice.
 */
export type RecalcStatus =
  'match' | 'difference' | 'affected' | 'not_calculable' | 'not_printed' | 'later';

export const recalcStatusLabels: Record<RecalcStatus, string> = {
  match: 'Match',
  difference: 'Difference',
  affected: 'Follows a difference',
  not_calculable: 'Not calculable',
  not_printed: 'Not printed',
  later: 'Settled later',
};

export type RecalcGroup = 'weights' | 'metals' | 'charges' | 'totals';

export interface RecalcRow {
  /** `wmt`, `dmt`, `contained:<El>`, `payable:<metal>`, `charge:<code>`, `penalty`, `total`, `provisional`. */
  key: string;
  group: RecalcGroup;
  label: string;
  /** WMT, DMT, the printed unit of a contained metal, or the invoice currency. */
  unit: string;
  measure: 'quantity' | 'amount';
  /** The calculation in words, with the inputs it used. */
  formula: string;
  printed: string | null;
  recalculated: string | null;
  /** Printed minus recalculated, exact; null when either is missing. */
  difference: string | null;
  status: RecalcStatus;
  /** Shown highlighted: a difference, or a figure that follows one. */
  highlighted: boolean;
  /** Keys of the rows this figure is calculated from. */
  dependsOn: string[];
  note: string | null;
}

export interface RecalcTolerance {
  /** Absolute, in the invoice currency (default 0.01). */
  amount: string;
  /** Relative, in % (default 0.001). */
  quantityPct: string;
}

export interface InvoiceRecalculation {
  /** False for an invoice whose figures Hedgile computed from lots: there is no vendor arithmetic to check. */
  applies: boolean;
  reason: string | null;
  kind: InvoiceKind;
  currency: string;
  tolerance: RecalcTolerance;
  rows: RecalcRow[];
  /** Rows highlighted (differences and the figures that follow them). */
  highlighted: number;
  /** Rows with a difference of their own. */
  differences: number;
  /** The penalty engine stage used for the penalty line; null when the contract has no penalty schedule. */
  penaltyStage: PenaltyStage | null;
}

/** The penalty deduction the engine works out for the invoice's delivery (positive = deducted). */
export interface RecalcPenalty {
  stage: PenaltyStage;
  /** The engine's amount for that stage; null when it cannot be calculated. */
  amount: string | null;
  /** Why it is null (no analysis, missing assay ...). */
  reason: string | null;
}

export interface RecalcInput {
  kind: InvoiceKind;
  currency: string;
  printed: PrintedInvoice | null | undefined;
  /** The invoice's total value and amount due as printed (stored on the invoice). */
  total: string;
  invoicedPct: string;
  amountDue: string;
  /** Only when the contract has an impurity penalty schedule. */
  penalty?: RecalcPenalty | null;
  tolerance: RecalcTolerance;
  rounding?: RoundingRules;
}

export const NOT_PRINTED_REASON =
  'Not a printed invoice: its figures were calculated by Hedgile from the lots, so there is no vendor arithmetic to recalculate.';

const ZERO = amount('0');
const HUNDRED = amount('100');
const abs = (a: Amount): Amount => (a.num < 0n ? { num: -a.num, den: a.den } : a);
const cmp = (a: Amount, b: Amount): number => {
  const l = a.num * b.den;
  const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
};
const pct = (a: Amount, p: Amount): Amount => div(mul(a, p), HUNDRED);
const plain = (a: Amount): string => toDecimalString(a);
const isDecimal = (v: string | null | undefined): v is string =>
  typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim());
const num = (v: string): Amount => amount(v.trim());

/** A printed unit as a unit Hedgile converts: MT / t / tonnes -> mt, lb -> lb, kg -> kg; else null. */
export function unitOfPrinted(text: string | null | undefined): Unit | null {
  const t = (text ?? '')
    .trim()
    .replace(/^(\$|usd)\s*\/?\s*/i, '')
    .replace(/^per\s+/i, '')
    .trim()
    .toLowerCase();
  if (/^(mt|t|dmt|wmt|tonnes?|metric tons?)$/.test(t)) return 'mt';
  if (/^(lb|lbs|pounds?)$/.test(t)) return 'lb';
  if (t === 'kg') return 'kg';
  return null;
}

/** The basis of a printed charge: per WMT, per DMT or per payable lb of an element. */
export function chargeBasisOfPrinted(
  text: string | null | undefined,
  elements: readonly string[]
): { basis: 'wmt' | 'dmt' } | { basis: 'payable_lb'; element: string } | null {
  const t = (text ?? '').trim();
  if (/wmt/i.test(t)) return { basis: 'wmt' };
  if (/dmt/i.test(t)) return { basis: 'dmt' };
  if (/\blbs?\b/i.test(t)) {
    const element = elements.find((e) => new RegExp(`\\b${e}\\b`, 'i').test(t));
    if (element) return { basis: 'payable_lb', element };
  }
  return null;
}

const PENALTY_NAME = /penalt/i;

/** Whether a printed charge is the impurity penalty (its name says so). */
export const isPenaltyCharge = (name: string): boolean => PENALTY_NAME.test(name);

interface Calc {
  value: Amount | null;
  formula: string;
  note?: string | null;
}

/**
 * Every derived figure of the invoice recalculated from its own printed inputs, printed against
 * recalculated with the difference and the status of each line.
 */
export function recalculateInvoice(input: RecalcInput): InvoiceRecalculation {
  const tolerance = input.tolerance;
  const base = {
    kind: input.kind,
    currency: input.currency,
    tolerance,
    penaltyStage: input.penalty?.stage ?? null,
  };
  const p = input.printed;
  if (!p) {
    return {
      ...base,
      applies: false,
      reason: NOT_PRINTED_REASON,
      rows: [],
      highlighted: 0,
      differences: 0,
    };
  }
  const rules = input.rounding ?? DEFAULT_ROUNDING;
  const qty = (a: Amount) => toDecimalString(roundQuantity(a, rules), rules.quantityDecimals);
  const money = (a: Amount) => toDecimalString(roundValue(a, rules), rules.valueDecimals);
  const cur = input.currency;
  const rows: RecalcRow[] = [];

  const push = (
    row: Omit<RecalcRow, 'difference' | 'status' | 'highlighted' | 'recalculated' | 'formula'> & {
      calc: Calc;
      later?: boolean;
    }
  ) => {
    const { calc, later, ...rest } = row;
    const recalculated =
      calc.value === null ? null : row.measure === 'quantity' ? qty(calc.value) : money(calc.value);
    let status: RecalcStatus;
    let difference: string | null = null;
    if (later) status = 'later';
    else if (recalculated === null) status = 'not_calculable';
    else if (!isDecimal(row.printed)) status = 'not_printed';
    else {
      const diff = sub(num(row.printed), num(recalculated));
      difference = plain(diff);
      status = beyond(diff, num(recalculated), row.measure, tolerance) ? 'difference' : 'match';
    }
    rows.push({
      ...rest,
      formula: calc.formula,
      note: calc.note ?? rest.note,
      recalculated,
      difference,
      status,
      highlighted: false,
    });
  };
  const printedOf = (v: string | null | undefined): Amount | null => (isDecimal(v) ? num(v) : null);

  // Weights: WMT from the weight lines, DMT from the printed WMT and moisture.
  const lines = p.weightLines;
  const linesInTonnes = lines.every((l) => unitOfPrinted(l.unit) === 'mt');
  push({
    key: 'wmt',
    group: 'weights',
    label: 'Wet weight',
    unit: 'WMT',
    measure: 'quantity',
    printed: p.totalWmt,
    dependsOn: [],
    note: null,
    calc:
      lines.length === 0
        ? { value: null, formula: 'Σ weight lines', note: 'No weight lines printed' }
        : !linesInTonnes
          ? { value: null, formula: 'Σ weight lines', note: 'A weight line is not in tonnes' }
          : {
              value: lines.reduce((s, l) => add(s, num(l.wetWeight)), ZERO),
              formula: `Σ weight lines (${lines.map((l) => l.wetWeight).join(' + ')})`,
            },
  });

  const wmt = printedOf(p.totalWmt);
  const h2o = printedOf(p.moisturePct);
  push({
    key: 'dmt',
    group: 'weights',
    label: 'Dry weight',
    unit: 'DMT',
    measure: 'quantity',
    printed: p.dmt,
    dependsOn: ['wmt'],
    note: null,
    calc:
      wmt === null || h2o === null
        ? {
            value: null,
            formula: 'WMT x (1 - H2O %)',
            note: wmt === null ? 'No WMT printed' : 'No moisture printed',
          }
        : {
            value: div(mul(wmt, sub(HUNDRED, h2o)), HUNDRED),
            formula: `${p.totalWmt} WMT x (1 - ${p.moisturePct} %)`,
          },
  });

  // Contained metal per element, from the printed DMT.
  const dmt = printedOf(p.dmt);
  for (const m of p.containedMetals) {
    const unit = unitOfPrinted(m.unit);
    const grade = printedOf(m.gradePct);
    const tonnes = dmt !== null && grade !== null ? pct(dmt, grade) : null;
    push({
      key: `contained:${m.element}`,
      group: 'weights',
      label: `Contained ${m.element}`,
      unit: m.unit,
      measure: 'quantity',
      printed: m.quantity,
      dependsOn: ['dmt'],
      note: null,
      calc:
        tonnes === null
          ? { value: null, formula: 'DMT x grade %', note: 'No DMT printed' }
          : unit === null
            ? { value: null, formula: 'DMT x grade %', note: `Unit ${m.unit} is not known` }
            : {
                value: convert(tonnes, 'mt', unit),
                formula:
                  unit === 'mt'
                    ? `${p.dmt} DMT x ${m.gradePct} %`
                    : unit === 'lb'
                      ? `${p.dmt} DMT x ${m.gradePct} % x 2,204.62262 lb/t`
                      : `${p.dmt} DMT x ${m.gradePct} % x 1,000 kg/t`,
              },
    });
  }

  // Payable amount per metal, from the printed contained quantity.
  const containedOf = (metal: string) =>
    p.containedMetals.find((m) => m.element.toLowerCase() === metal.toLowerCase()) ?? null;
  const payableKeys: string[] = [];
  for (const l of p.priceLines) {
    const contained = containedOf(l.metal);
    const fromUnit = contained ? unitOfPrinted(contained.unit) : null;
    const priceUnit = unitOfPrinted(l.priceUnit);
    const key = `payable:${l.metal}`;
    payableKeys.push(key);
    let calc: Calc;
    if (!contained) {
      calc = {
        value: null,
        formula: 'contained x unit price x payable %',
        note: `No contained ${l.metal} printed`,
      };
    } else if (fromUnit === null || priceUnit === null) {
      calc = {
        value: null,
        formula: 'contained x unit price x payable %',
        note: `Price unit ${l.priceUnit} does not fit the contained unit ${contained.unit}`,
      };
    } else {
      const q = convert(num(contained.quantity), fromUnit, priceUnit);
      calc = {
        value: pct(mul(q, num(l.unitPrice)), num(l.payablePct)),
        formula: `${contained.quantity} ${contained.unit}${fromUnit === priceUnit ? '' : ` (in ${priceUnit})`} x ${l.unitPrice} ${l.priceUnit} x ${l.payablePct} %`,
      };
    }
    push({
      key,
      group: 'metals',
      label: `Payable ${l.metal}`,
      unit: cur,
      measure: 'amount',
      printed: l.payableAmount,
      dependsOn: contained ? [`contained:${contained.element}`] : [],
      note: null,
      calc,
    });
  }

  // Charges, from the printed basis quantity; the sign follows the printed amount (negative = deducted).
  const elements = p.containedMetals.map((m) => m.element);
  const penaltyLine = input.penalty ?? null;
  const printedPenalty = penaltyLine ? p.charges.find((c) => isPenaltyCharge(c.name)) : undefined;
  const chargeKeys: string[] = [];
  for (const c of p.charges) {
    if (c === printedPenalty) continue;
    const key = `charge:${c.code}`;
    const label = c.name;
    if (c.onFinal) {
      push({
        key,
        group: 'charges',
        label,
        unit: cur,
        measure: 'amount',
        printed: null,
        dependsOn: [],
        note: null,
        later: true,
        calc: {
          value: null,
          formula: 'on the final invoice',
          note: 'Settled on the final invoice',
        },
      });
      continue;
    }
    chargeKeys.push(key);
    const basis = chargeBasisOfPrinted(c.unitBasis, elements);
    const rate = printedOf(c.rate);
    const deducted = !isDecimal(c.amount) || num(c.amount).num <= 0n;
    const sign = deducted ? amount('-1') : amount('1');
    let calc: Calc;
    let dependsOn: string[] = [];
    if (rate === null) {
      calc = { value: null, formula: 'basis x rate', note: 'No rate printed' };
    } else if (basis === null) {
      calc = {
        value: null,
        formula: 'basis x rate',
        note: `Basis ${c.unitBasis ?? '–'} is not known`,
      };
    } else if (basis.basis === 'wmt' || basis.basis === 'dmt') {
      const q = basis.basis === 'wmt' ? wmt : dmt;
      const name = basis.basis.toUpperCase();
      dependsOn = [basis.basis];
      calc =
        q === null
          ? { value: null, formula: `${name} x rate`, note: `No ${name} printed` }
          : {
              value: mul(sign, mul(q, rate)),
              formula: `${deducted ? '- ' : ''}${basis.basis === 'wmt' ? p.totalWmt : p.dmt} ${name} x ${c.rate}`,
            };
    } else {
      const element = basis.basis === 'payable_lb' ? basis.element : '';
      const contained = containedOf(element);
      const priceLine = p.priceLines.find((l) => l.metal.toLowerCase() === element.toLowerCase());
      const fromUnit = contained ? unitOfPrinted(contained.unit) : null;
      dependsOn = contained ? [`contained:${contained.element}`] : [];
      calc =
        !contained || !priceLine || fromUnit === null
          ? {
              value: null,
              formula: `payable lb ${element} x rate`,
              note: `No contained ${element} or payable % printed`,
            }
          : {
              value: mul(
                sign,
                mul(
                  pct(convert(num(contained.quantity), fromUnit, 'lb'), num(priceLine.payablePct)),
                  rate
                )
              ),
              formula: `${deducted ? '- ' : ''}${contained.quantity} ${contained.unit} x ${priceLine.payablePct} % payable x ${c.rate}`,
            };
    }
    push({
      key,
      group: 'charges',
      label,
      unit: cur,
      measure: 'amount',
      printed: c.amount,
      dependsOn,
      note: null,
      calc,
    });
  }

  // The impurity penalty: a separate deduction line from the penalty engine (provisional or final amount).
  if (penaltyLine) {
    const engine = penaltyLine.amount === null ? null : num(penaltyLine.amount);
    const printedAmount = printedPenalty?.amount ?? null;
    push({
      key: 'penalty',
      group: 'charges',
      label: `Impurity penalties (${penaltyLine.stage})`,
      unit: cur,
      measure: 'amount',
      // an invoice that prints no penalty line deducts nothing for it
      printed: isDecimal(printedAmount) ? printedAmount : '0.00',
      dependsOn: [],
      note: null,
      calc:
        engine === null
          ? {
              value: null,
              formula: `- ${penaltyLine.stage} penalty of the penalty engine`,
              note: penaltyLine.reason ?? 'The penalty engine cannot calculate it',
            }
          : {
              value: mul(amount('-1'), engine),
              formula: `- ${penaltyLine.stage} penalty of the penalty engine (${penaltyLine.amount})`,
              note: printedPenalty ? null : 'The invoice prints no penalty deduction',
            },
    });
  }

  // Total value from the printed line amounts (the recalculated one where nothing is printed).
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const lineValue = (key: string): Amount | null => {
    const r = byKey.get(key);
    if (!r) return null;
    // a penalty the invoice does not print is deducted at the engine's amount (nothing printed upstream)
    const printedHere = key === 'penalty' ? Boolean(printedPenalty) : isDecimal(r.printed);
    if (printedHere && isDecimal(r.printed)) return num(r.printed);
    return r.recalculated === null ? null : num(r.recalculated);
  };
  const totalKeys = [...payableKeys, ...chargeKeys, ...(penaltyLine ? ['penalty'] : [])];
  const parts = totalKeys.map((k) => ({ k, v: lineValue(k) }));
  const missing = parts.filter((x) => x.v === null).map((x) => byKey.get(x.k)?.label ?? x.k);
  push({
    key: 'total',
    group: 'totals',
    label: 'Total value',
    unit: cur,
    measure: 'amount',
    printed: input.total,
    dependsOn: totalKeys,
    note: null,
    calc:
      missing.length > 0
        ? { value: null, formula: 'Σ payable - Σ charges', note: `Missing: ${missing.join(', ')}` }
        : {
            value: parts.reduce((s, x) => add(s, x.v ?? ZERO), ZERO),
            formula: 'Σ payable amounts - Σ charges',
          },
  });

  if (input.kind === 'provisional') {
    const total = printedOf(input.total);
    const provisionalPct = printedOf(input.invoicedPct);
    push({
      key: 'provisional',
      group: 'totals',
      label: 'Provisional amount due',
      unit: cur,
      measure: 'amount',
      printed: input.amountDue,
      dependsOn: ['total'],
      note: null,
      calc:
        total === null || provisionalPct === null
          ? { value: null, formula: 'total x provisional %', note: 'No provisional % printed' }
          : {
              value: pct(total, provisionalPct),
              formula: `${input.total} x ${input.invoicedPct} %`,
            },
    });
  }

  // A figure that is right by its own arithmetic but follows a figure that differs is affected.
  const state = new Map<string, RecalcStatus>();
  for (const r of rows) {
    if (
      r.status === 'match' &&
      r.dependsOn.some((d) => {
        const s = state.get(d);
        return s === 'difference' || s === 'affected';
      })
    ) {
      r.status = 'affected';
    }
    r.highlighted = r.status === 'difference' || r.status === 'affected';
    state.set(r.key, r.status);
  }
  return {
    ...base,
    applies: true,
    reason: null,
    rows,
    highlighted: rows.filter((r) => r.highlighted).length,
    differences: rows.filter((r) => r.status === 'difference').length,
  };
}

/**
 * Whether a difference is beyond the tolerance (strictly: exactly at it is a match). Amounts: absolute,
 * |difference| > tolerance. Quantities: relative, |difference| / |recalculated| x 100 > tolerance %;
 * with a recalculated 0 any difference is beyond.
 */
export function beyond(
  difference: Amount,
  recalculated: Amount,
  measure: 'quantity' | 'amount',
  tolerance: RecalcTolerance
): boolean {
  const d = abs(difference);
  if (measure === 'amount') return cmp(d, num(tolerance.amount)) > 0;
  if (recalculated.num === 0n) return d.num !== 0n;
  return cmp(mul(d, HUNDRED), mul(abs(recalculated), num(tolerance.quantityPct))) > 0;
}

/**
 * The penalty deduction of an invoice from the penalty engine's result for its contract: the provisional
 * amount for a provisional invoice, the final amount for a final invoice, summed over the sources of the
 * invoice's delivery (its lots, numbered `<delivery>/<nn>`, or the delivery itself when it has no lots and
 * declared assays); every source of the contract when the invoice has no delivery.
 */
export function penaltyForInvoice(
  result: ContractPenalties,
  invoice: { kind: InvoiceKind; deliveryId: string | null; deliveryNumber: string | null }
): RecalcPenalty {
  const stage: PenaltyStage = invoice.kind;
  const sources = invoice.deliveryId
    ? result.sources.filter((s) =>
        s.kind === 'delivery'
          ? s.id === invoice.deliveryId
          : invoice.deliveryNumber !== null && s.number.startsWith(`${invoice.deliveryNumber}/`)
      )
    : result.sources;
  if (sources.length === 0) {
    return {
      stage,
      amount: null,
      reason: 'No lot or declared analysis of the delivery to work the penalty from',
    };
  }
  const stages = sources.map((s) => s[stage]);
  if (stages.some((x) => x.status === 'no_analysis')) {
    return {
      stage,
      amount: null,
      reason: `No ${stage === 'final' ? 'final (FA)' : 'provisional (PA)'} analysis to work the penalty from`,
    };
  }
  if (stages.some((x) => x.amount === null)) {
    return { stage, amount: null, reason: 'An assay or weight the penalty needs is missing' };
  }
  const total = stages.reduce((sum, x) => add(sum, num(x.amount ?? '0')), ZERO);
  return { stage, amount: toDecimalString(roundValue(total), 2), reason: null };
}
