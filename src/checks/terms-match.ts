/**
 * Terms and price match (story 6b1d7e86; browser-safe, pure): the commercial terms a printed invoice states,
 * compared with the contract and its pricing lines, next to the three-way match's quantity comparison.
 *
 * Checks and their rule (`exact`: highlighted on any difference; `tolerance`: highlighted when the deviation
 * is strictly more than the three-way match tolerance of Settings > Parameters, exactly at it passes):
 *   payable:<El>      payable % per metal vs the pricing line that prices the invoice      exact
 *   price:<El>        unit price vs Hedgile's own average of that line's QP, converted to
 *                     the printed price unit ($/MT, $/lb)                                  tolerance
 *   pricingMonth:<El> printed pricing month vs the pricing line's QP month (resolved, or
 *                     estimated for an event QP whose date is not confirmed)               exact
 *   charge:<code>     rate (signed: deducted negative) vs the contract charge              tolerance
 *   chargeBasis:<code> unit basis vs the contract charge's (WMT, DMT, lb payable El)       exact
 *                     a charge on one side only is flagged (both rows)
 *   penalty           printed impurity penalty vs the penalty engine's amount              tolerance
 *                     a penalty on one side only is flagged
 *   provisionalPct    invoiced % vs the contract's provisional %                           tolerance
 *   currency          invoice currency vs contract currency                                exact
 *   incoterm          the rule (first word of the printed text) vs the contract's rule     exact
 *   incotermPlace     the rest of the printed text vs the contract's place, both
 *                     normalised (case, punctuation, "Port of Loading in" / "Port of" ...)  exact
 *   origin            printed country (name or code, via `countryCodeOf`) vs the item's
 *                     ISO code                                                             exact
 *   dueDate           due date vs invoice date + the contract's payment days               exact
 * A field only one side states (the contract states no incoterm or origin, the invoice prints no due date)
 * is shown as "not stated", never highlighted; charges and penalties are the exception (AC3, AC6).
 */
import { countryCodeOf, countryLabel } from '../ui/countries.js';
import { kgToUnitAmount } from '../prices/price-units.js';
import { amount, mul, roundTo, sub, toDecimalString, type Amount } from '../units/decimal.js';
import type { Unit } from '../units/units.js';
import type { Charge } from '../contracts/contracts.js';
import { chargeBasisText, signedUnitCost } from '../contracts/charges.js';
import type { InvoiceKind, PrintedCharge, PrintedInvoice } from '../invoices/invoices.js';
import {
  chargeBasisOfPrinted,
  isPenaltyCharge,
  unitOfPrinted,
  type RecalcPenalty,
} from '../invoices/recalculate.js';
import { deviationText, exceeds, toleranceAmount } from './deviation.js';

/**
 * `match`: equal, or within the tolerance; `deviation`: differs (exact field) or beyond the tolerance;
 * `one_side`: a charge or penalty on the invoice or on the contract only; `not_stated`: one side does not
 * state the field (information, not a mismatch); `not_comparable`: Hedgile has no figure (no price published).
 */
export type TermsStatus = 'match' | 'deviation' | 'one_side' | 'not_stated' | 'not_comparable';

export const termsStatusLabels: Record<TermsStatus, string> = {
  match: 'Match',
  deviation: 'Deviation',
  one_side: 'One side only',
  not_stated: 'Not stated',
  not_comparable: 'n/a',
};

export type TermsGroup = 'payable' | 'prices' | 'charges' | 'terms';

export const termsGroups: { group: TermsGroup; title: string }[] = [
  { group: 'payable', title: 'Payable %' },
  { group: 'prices', title: 'Unit prices and pricing month' },
  { group: 'charges', title: 'Charges and penalties' },
  { group: 'terms', title: 'Commercial terms' },
];

export interface TermsRow {
  key: string;
  group: TermsGroup;
  label: string;
  /** The unit of contract and invoice values ("%", "$/MT", "USD/WMT"); empty for texts and dates. */
  unit: string;
  rule: 'exact' | 'tolerance';
  /** What the contract (or Hedgile from the contract's terms) says; null when it says nothing. */
  contract: string | null;
  /** What the invoice prints; null when it prints nothing. */
  invoice: string | null;
  /** Where the contract value comes from ("Contract pricing line", "Provisional QP 2018-12-03 to ..."). */
  source: string;
  /** Tolerance rows: signed deviation in % (5 decimals); exact rows: the difference in words ("+2 days"). */
  deviation: string | null;
  status: TermsStatus;
  /** A deviation, or a charge / penalty on one side only. */
  highlighted: boolean;
  note: string | null;
}

export interface TermsMatch {
  /** False for an invoice whose figures Hedgile computed: the three-way match compares its terms. */
  applies: boolean;
  reason: string | null;
  kind: InvoiceKind;
  /** The three-way match tolerance (Settings > Parameters) used for the tolerance rows. */
  tolerancePct: number;
  rows: TermsRow[];
  highlighted: number;
}

/** A pricing line as the terms match reads it: the line that prices the invoice's metal. */
export interface TermsPricingLine {
  /** Element symbol ("Ni"). */
  symbol: string;
  /** The reference's name ("LME Nickel Cash Settlement"). */
  referenceName: string;
  kind: 'provisional' | 'final';
  payablePct: string;
  /** The QP as the engine resolved it; null until it has run. */
  qpMonth: string | null;
  qpStart: string | null;
  qpEnd: string | null;
  qpEstimated: boolean;
  /** Hedgile's average of the QP, USD per kg (exact text); null when no price is published. */
  priceKg: string | null;
}

export interface TermsContract {
  currency: string;
  provisionalPct: string;
  paymentDaysProvisional: number | null;
  paymentDaysFinal: number | null;
  incoterm?: string | null;
  incotermPlace?: string | null;
  incotermVersion?: string | null;
  /** ISO code of the item's country of origin; null when the contract states none. */
  originCountry: string | null;
  charges: Charge[];
  /** The contract has an impurity penalty schedule. */
  hasPenaltySchedule: boolean;
}

export interface TermsInput {
  kind: InvoiceKind;
  currency: string;
  invoiceDate: string;
  dueDate: string | null;
  invoicedPct: string;
  printed: PrintedInvoice | null | undefined;
  contract: TermsContract;
  /** The pricing line per metal that prices this invoice (`pricingLineFor(..., kind)`). */
  lines: TermsPricingLine[];
  /** The penalty engine's amount for this invoice (contracts with a schedule only). */
  penalty: RecalcPenalty | null;
  tolerancePct: number;
}

export const NOT_PRINTED_TERMS =
  'Not a printed invoice: its terms were taken from the contract when Hedgile calculated it; the three-way match below compares them.';

const isDecimal = (v: string | null | undefined): v is string =>
  typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim());
const equalAmounts = (a: string, b: string): boolean =>
  sub(amount(a.trim()), amount(b.trim())).num === 0n;

/** Plain decimal text, rounded once to `places`, trailing zeros trimmed. */
function show(a: Amount, places = 5): string {
  const text = toDecimalString(roundTo(a, places), places);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

/** ISO date + n days (UTC). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (b - a). */
function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * 60 * 60 * 1000)
  );
}

/**
 * A printed incoterm split into its rule and named place: "FOB Port of Prony Bay, New Caledonia" ->
 * FOB + "Port of Prony Bay, New Caledonia". The rule is the first word, upper-cased; a trailing
 * "(Incoterms 2020)" / "Incoterms 2010" is dropped from the place.
 */
export function splitPrintedIncoterm(text: string | null | undefined): {
  rule: string | null;
  place: string | null;
} {
  const t = (text ?? '').trim();
  if (!t) return { rule: null, place: null };
  const [first = '', ...rest] = t.split(/\s+/);
  const place = rest
    .join(' ')
    .replace(/\(?\s*incoterms?\s*(\d{4})?\s*\)?\s*$/i, '')
    .replace(/^[,\s]+|[,\s]+$/g, '');
  return { rule: first.replace(/[^A-Za-z]/g, '').toUpperCase() || null, place: place || null };
}

/**
 * A named place reduced to what identifies it, so the printed text and the contract's can be compared:
 * case, accents and punctuation ignored, and the generic words in front ("Port of Loading in", "Port of
 * Discharge", "Port of", "Named place", "Port") left out. "Port of Prony Bay, New Caledonia" and "Port of
 * Loading in Prony Bay New Caledonia" both read "prony bay new caledonia".
 */
export function normalisePlace(text: string | null | undefined): string {
  let t = (text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const prefixes = [
    /^named place (of )?(delivery |destination )?(in |at )?/,
    /^port of (loading|discharge|shipment|destination) (in |at )?/,
    /^port of /,
    /^port /,
  ];
  for (const p of prefixes) t = t.replace(p, '');
  return t.replace(/\s+/g, ' ').trim();
}

/** A charge name or code reduced for matching: "Shipping & Handling" and "Shipping and handling" agree. */
function chargeKey(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/^(and|of|the|charges?|costs?|fees?)$/.test(w))
    .join(' ');
}
const codeKey = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * The contract charge a printed charge stands for: the same code (punctuation ignored: S&H = SH), else the
 * same name ("Shipping & Handling" = "Shipping and handling", "Treatment Charge" = "Treatment").
 */
export function contractChargeFor(
  printed: Pick<PrintedCharge, 'code' | 'name'>,
  charges: readonly Charge[]
): Charge | undefined {
  const name = chargeKey(printed.name);
  return (
    charges.find((c) => codeKey(c.code) === codeKey(printed.code)) ??
    charges.find(
      (c) => name !== '' && (chargeKey(c.description) === name || chargeKey(c.code) === name)
    )
  );
}

/** A price unit as printed ("$/MT") or, without one, as Hedgile names it. */
const priceUnitText = (printed: string | null, unit: Unit, currency: string): string =>
  printed?.trim() || `${currency}/${unit === 'mt' ? 't' : unit}`;

/** The rule's status of two exact values; `null` on either side is "not stated". */
function exactStatus(contract: string | null, invoice: string | null, same: boolean): TermsStatus {
  if (contract === null || invoice === null) return 'not_stated';
  return same ? 'match' : 'deviation';
}

/** The terms and prices of a printed invoice compared with its contract and pricing lines. */
export function termsMatch(input: TermsInput): TermsMatch {
  const base = { kind: input.kind, tolerancePct: input.tolerancePct };
  const p = input.printed;
  if (!p) return { ...base, applies: false, reason: NOT_PRINTED_TERMS, rows: [], highlighted: 0 };
  const tolerance = toleranceAmount(input.tolerancePct);
  const c = input.contract;
  const rows: TermsRow[] = [];
  const push = (r: Omit<TermsRow, 'highlighted' | 'note'> & { note?: string | null }): void => {
    rows.push({
      ...r,
      note: r.note ?? null,
      highlighted: r.status === 'deviation' || r.status === 'one_side',
    });
  };
  /** A numeric row under the tolerance rule. */
  const numeric = (
    r: Omit<TermsRow, 'highlighted' | 'note' | 'status' | 'deviation' | 'rule'> & {
      expected: Amount | null;
      actual: Amount | null;
      note?: string | null;
      missing?: TermsStatus;
    }
  ): void => {
    const { expected, actual, missing, ...rest } = r;
    if (expected === null || actual === null) {
      push({
        ...rest,
        rule: 'tolerance',
        deviation: null,
        status: missing ?? (actual === null ? 'not_stated' : 'not_comparable'),
      });
      return;
    }
    push({
      ...rest,
      rule: 'tolerance',
      deviation: deviationText(expected, actual),
      status: exceeds(expected, actual, tolerance) ? 'deviation' : 'match',
    });
  };

  const lineOf = (symbol: string): TermsPricingLine | undefined =>
    input.lines.find((l) => l.symbol.toLowerCase() === symbol.trim().toLowerCase());
  const lineSource = (l: TermsPricingLine): string =>
    `${l.kind === 'provisional' ? 'Provisional' : 'Final'} pricing line, ${l.referenceName}`;
  const metals = [
    ...p.priceLines.map((l) => l.metal.trim()),
    ...input.lines
      .map((l) => l.symbol)
      .filter((s) => !p.priceLines.some((l) => lineOf(l.metal)?.symbol === s)),
  ];

  // ---- Payable % per metal (exact)
  for (const metal of metals) {
    const printed = p.priceLines.find((l) => l.metal.trim() === metal);
    const line = lineOf(metal);
    const contract = line ? line.payablePct : null;
    const invoice = printed && isDecimal(printed.payablePct) ? printed.payablePct.trim() : null;
    const same = contract !== null && invoice !== null && equalAmounts(contract, invoice);
    push({
      key: `payable:${metal}`,
      group: 'payable',
      label: `${metal} payable`,
      unit: '%',
      rule: 'exact',
      contract,
      invoice,
      source: line ? lineSource(line) : 'No pricing line for this metal',
      deviation:
        contract !== null && invoice !== null && !same
          ? show(sub(amount(invoice), amount(contract)))
          : null,
      status: exactStatus(contract, invoice, same),
    });
  }

  // ---- Unit price per metal vs Hedgile's QP average (tolerance), converted to the printed unit
  for (const metal of metals) {
    const printed = p.priceLines.find((l) => l.metal.trim() === metal);
    const line = lineOf(metal);
    const unit: Unit = unitOfPrinted(printed?.priceUnit) ?? 'mt';
    const unitText = priceUnitText(printed?.priceUnit ?? null, unit, input.currency);
    const priceKg = line?.priceKg ?? null;
    const expected = priceKg !== null ? kgToUnitAmount(amount(priceKg), unit) : null;
    const actual =
      printed && isDecimal(printed.unitPrice) ? amount(printed.unitPrice.trim()) : null;
    const qp =
      line?.qpStart && line.qpEnd
        ? `${line.kind === 'provisional' ? 'Provisional' : 'Final'} QP ${line.qpStart} to ${line.qpEnd}${line.qpEstimated ? ' (estimated)' : ''}, ${line.referenceName}`
        : line
          ? `${lineSource(line)}: QP not resolved yet`
          : 'No pricing line for this metal';
    const unknownUnit = printed && unitOfPrinted(printed.priceUnit) === null;
    numeric({
      key: `price:${metal}`,
      group: 'prices',
      label: `${metal} unit price`,
      unit: unitText,
      contract: expected === null ? null : show(expected, 5),
      invoice: printed?.unitPrice.trim() || null,
      source: line && priceKg === null && line.qpStart ? `${qp}: no price published` : qp,
      // Hedgile's prices are USD: an invoice in another currency has nothing to compare its prices with
      expected: unknownUnit || input.currency !== 'USD' ? null : expected,
      actual,
      missing: !line ? 'not_stated' : actual === null ? 'not_stated' : 'not_comparable',
      note: unknownUnit
        ? `Price unit ${printed?.priceUnit ?? ''} is not one Hedgile converts ($/MT, $/lb, $/kg)`
        : input.currency !== 'USD'
          ? 'Hedgile prices are in USD'
          : null,
    });
  }

  // ---- Pricing month printed vs the QP month of each metal's pricing line (exact)
  for (const metal of metals) {
    const line = lineOf(metal);
    const contract = line?.qpMonth ?? null;
    const invoice = p.pricingMonth?.trim() || null;
    push({
      key: `pricingMonth:${metal}`,
      group: 'prices',
      label: `${metal} pricing month`,
      unit: '',
      rule: 'exact',
      contract,
      invoice,
      source: line
        ? `${line.kind === 'provisional' ? 'Provisional' : 'Final'} QP month${line.qpEstimated ? ' (estimated from the best event date)' : ''}`
        : 'No pricing line for this metal',
      deviation: null,
      status: exactStatus(contract, invoice, contract === invoice),
    });
  }

  // ---- Charges: rate (tolerance) and unit basis (exact); one side only is flagged
  const elements = metals;
  const used = new Set<Charge>();
  for (const pc of p.charges.filter((x) => !isPenaltyCharge(x.name))) {
    const cc = contractChargeFor(pc, c.charges);
    const label = pc.name || pc.code;
    const key = cc?.code ?? pc.code;
    if (cc) used.add(cc);
    const basis = chargeBasisOfPrinted(pc.unitBasis, elements);
    const unit = `${input.currency}/${basis ? (basis.basis === 'payable_lb' ? `lb ${basis.element}` : basis.basis.toUpperCase()) : (pc.unitBasis ?? '–')}`;
    if (!cc) {
      push({
        key: `charge:${key}`,
        group: 'charges',
        label,
        unit,
        rule: 'tolerance',
        contract: null,
        invoice: pc.rate?.trim() || (pc.onFinal ? 'on the final invoice' : null),
        source: 'Contract charges',
        deviation: null,
        status: 'one_side',
        note: `On the invoice only: the contract has no such charge${pc.onFinal ? ' (the invoice settles it on the final invoice)' : ''}`,
      });
      continue;
    }
    // The printed rate is a size; its sign is the printed amount's (negative = deducted). Without an amount
    // (settled on the final invoice) the sign is unknown and the sizes are compared.
    const signKnown = isDecimal(pc.amount);
    const deducted = signKnown ? amount(pc.amount as string).num < 0n : true;
    const contractSigned = amount(signKnown ? signedUnitCost(cc) : cc.amountPerWmt);
    const rate = isDecimal(pc.rate) ? amount(pc.rate.trim().replace(/^-/, '')) : null;
    const invoiceSigned =
      rate === null ? null : signKnown && deducted ? mul(amount('-1'), rate) : rate;
    const ccText = cc.direction === 'add' ? `+${cc.amountPerWmt}` : cc.amountPerWmt;
    numeric({
      key: `charge:${key}`,
      group: 'charges',
      label: `${label} rate`,
      unit: `${input.currency}/${cc.unitBasis === 'payable_lb' ? `lb ${cc.element ?? ''}` : cc.unitBasis.toUpperCase()}`,
      contract: `${ccText}${cc.direction === 'deduct' ? ' (deducted)' : ' (added)'}`,
      invoice:
        rate === null
          ? null
          : `${signKnown && !deducted ? '+' : ''}${show(rate)}${signKnown ? (deducted ? ' (deducted)' : ' (added)') : ''}`,
      source: `Contract charge ${cc.code}`,
      expected: contractSigned,
      actual: invoiceSigned,
      note: signKnown
        ? null
        : 'Settled on the final invoice: no amount printed, the rates are compared without sign',
    });
    const contractBasis = chargeBasisText(cc);
    const invoiceBasis = basis
      ? chargeBasisText({
          unitBasis: basis.basis,
          element: basis.basis === 'payable_lb' ? basis.element : null,
        })
      : null;
    push({
      key: `chargeBasis:${key}`,
      group: 'charges',
      label: `${label} unit basis`,
      unit: '',
      rule: 'exact',
      contract: contractBasis,
      invoice: invoiceBasis ?? (pc.unitBasis?.trim() || null),
      source: `Contract charge ${cc.code}`,
      deviation: null,
      status:
        invoiceBasis === null
          ? pc.unitBasis?.trim()
            ? 'deviation'
            : 'not_stated'
          : invoiceBasis === contractBasis
            ? 'match'
            : 'deviation',
    });
  }
  for (const cc of c.charges.filter((x) => !used.has(x))) {
    push({
      key: `charge:${cc.code}`,
      group: 'charges',
      label: cc.description ?? cc.code,
      unit: `${input.currency}/${cc.unitBasis === 'payable_lb' ? `lb ${cc.element ?? ''}` : cc.unitBasis.toUpperCase()}`,
      rule: 'tolerance',
      contract: cc.direction === 'add' ? `+${cc.amountPerWmt}` : cc.amountPerWmt,
      invoice: null,
      source: `Contract charge ${cc.code}`,
      deviation: null,
      status: 'one_side',
      note: 'On the contract only: the invoice prints no such charge',
    });
  }

  // ---- Impurity penalty: printed line vs the penalty engine (tolerance); one side only is flagged
  const printedPenalty = p.charges.find((x) => isPenaltyCharge(x.name));
  if (printedPenalty || c.hasPenaltySchedule) {
    const engine = input.penalty?.amount ?? null;
    const stage = input.penalty?.stage ?? (input.kind === 'final' ? 'final' : 'provisional');
    const printedAmount =
      printedPenalty && isDecimal(printedPenalty.amount)
        ? amount(printedPenalty.amount.trim())
        : null;
    const common = {
      key: 'penalty',
      group: 'charges' as const,
      label: 'Impurity penalty',
      unit: input.currency,
      source: c.hasPenaltySchedule ? `Penalty engine, ${stage} stage` : 'Contract penalty schedule',
    };
    if (!c.hasPenaltySchedule) {
      push({
        ...common,
        rule: 'tolerance',
        contract: null,
        invoice: printedPenalty?.amount?.trim() ?? null,
        deviation: null,
        status: 'one_side',
        note: 'On the invoice only: the contract has no impurity penalty schedule',
      });
    } else if (engine === null) {
      push({
        ...common,
        rule: 'tolerance',
        contract: null,
        invoice: printedPenalty?.amount?.trim() ?? null,
        deviation: null,
        status: 'not_comparable',
        note: input.penalty?.reason ?? 'The penalty engine cannot calculate it',
      });
    } else {
      const expected = mul(amount('-1'), amount(engine));
      if (!printedPenalty && expected.num !== 0n) {
        push({
          ...common,
          rule: 'tolerance',
          contract: show(expected, 2),
          invoice: null,
          deviation: null,
          status: 'one_side',
          note: 'On the contract only: the invoice prints no penalty deduction',
        });
      } else {
        numeric({
          ...common,
          contract: show(expected, 2),
          invoice: printedPenalty ? (printedPenalty.amount?.trim() ?? null) : '0',
          expected,
          actual: printedPenalty ? printedAmount : amount('0'),
          missing: 'not_stated',
        });
      }
    }
  }

  // ---- Commercial terms
  if (input.kind === 'provisional') {
    numeric({
      key: 'provisionalPct',
      group: 'terms',
      label: 'Provisional %',
      unit: '%',
      contract: show(amount(c.provisionalPct)),
      invoice: isDecimal(input.invoicedPct) ? show(amount(input.invoicedPct)) : null,
      source: 'Contract provisional %',
      expected: amount(c.provisionalPct),
      actual: isDecimal(input.invoicedPct) ? amount(input.invoicedPct) : null,
    });
  }
  push({
    key: 'currency',
    group: 'terms',
    label: 'Currency',
    unit: '',
    rule: 'exact',
    contract: c.currency,
    invoice: input.currency,
    source: 'Contract',
    deviation: null,
    status: exactStatus(
      c.currency,
      input.currency,
      c.currency === input.currency.trim().toUpperCase()
    ),
  });

  const printedTerm = splitPrintedIncoterm(p.incoterm);
  const contractRule = c.incoterm?.trim().toUpperCase() || null;
  push({
    key: 'incoterm',
    group: 'terms',
    label: 'Incoterm rule',
    unit: '',
    rule: 'exact',
    contract: contractRule
      ? `${contractRule}${c.incotermVersion ? ` (Incoterms ${c.incotermVersion})` : ''}`
      : null,
    invoice: printedTerm.rule,
    source: 'Contract delivery terms',
    deviation: null,
    status: exactStatus(contractRule, printedTerm.rule, contractRule === printedTerm.rule),
    note: p.incoterm ? `Printed: ${p.incoterm}` : null,
  });
  const contractPlace = c.incotermPlace?.trim() || null;
  const samePlace =
    contractPlace !== null &&
    printedTerm.place !== null &&
    normalisePlace(contractPlace) === normalisePlace(printedTerm.place);
  push({
    key: 'incotermPlace',
    group: 'terms',
    label: 'Incoterm place',
    unit: '',
    rule: 'exact',
    contract: contractPlace,
    invoice: printedTerm.place,
    source: 'Contract delivery terms',
    deviation: null,
    status: exactStatus(contractPlace, printedTerm.place, samePlace),
    note:
      contractPlace !== null && printedTerm.place !== null
        ? `Compared as "${normalisePlace(contractPlace)}" and "${normalisePlace(printedTerm.place)}" (case, punctuation and "Port of (Loading in)" ignored)`
        : null,
  });

  const printedCode = countryCodeOf(p.countryOfOrigin) || null;
  const contractCode = c.originCountry?.trim().toUpperCase() || null;
  push({
    key: 'origin',
    group: 'terms',
    label: 'Country of origin',
    unit: '',
    rule: 'exact',
    contract: contractCode ? countryLabel(contractCode) : null,
    invoice: p.countryOfOrigin?.trim()
      ? printedCode
        ? countryLabel(printedCode)
        : p.countryOfOrigin.trim()
      : null,
    source: 'Contract item',
    deviation: null,
    status:
      contractCode === null || !p.countryOfOrigin?.trim()
        ? 'not_stated'
        : printedCode === contractCode
          ? 'match'
          : 'deviation',
    note: contractCode === null ? 'The contract states no country of origin' : null,
  });

  const days = input.kind === 'final' ? c.paymentDaysFinal : c.paymentDaysProvisional;
  const expectedDue = days === null ? null : addDays(input.invoiceDate, days);
  const dueDiff = expectedDue && input.dueDate ? daysBetween(expectedDue, input.dueDate) : null;
  push({
    key: 'dueDate',
    group: 'terms',
    label: 'Due date',
    unit: '',
    rule: 'exact',
    contract: expectedDue,
    invoice: input.dueDate,
    source:
      days === null
        ? `The contract states no ${input.kind} payment days`
        : `Invoice date ${input.invoiceDate} + ${days} days (${input.kind} payment days)`,
    deviation: dueDiff
      ? `${dueDiff > 0 ? '+' : ''}${dueDiff} ${Math.abs(dueDiff) === 1 ? 'day' : 'days'}`
      : null,
    status: exactStatus(expectedDue, input.dueDate, expectedDue === input.dueDate),
  });

  return {
    ...base,
    applies: true,
    reason: null,
    rows,
    highlighted: rows.filter((r) => r.highlighted).length,
  };
}
