/**
 * The repeatable parts of a purchase contract draft (browser-safe, pure). A draft field is one text, so
 * charge lines, pricing lines and the contractual analysis are written one line per row with the parts
 * separated by `|` (like the lots of a certificate of analysis):
 *
 *   charges:             name | unit cost | unit basis | currency        Shipping and handling | -80 | WMT | USD
 *   pricingLines:        reference | kind | payable % | QP rule | n days | M+ | month (YYYY-MM) or event
 *                        LME Nickel Cash Settlement | final | 70 | first_n_business_days | 10 | 1 |
 *   contractualAnalysis: element | min % | max % | value %                H2O | | 50 | 48
 *                        (the value, the figure the contract states, is optional: Ni | 40 | | 41)
 *   penalties:           elements | unit | free limit | step | rate per step | currency | rate basis | rejection limit | pro rata | cap
 *                        Pb+Zn | % | 3.0 | 1.0 | 1.50 | USD | dmt | 5.0 | no |
 *
 * Nothing here decides a business rule: the contract module validates what is created. These functions
 * only read the text, so the confirm form and the Claude tool can say which line they cannot read.
 */
import {
  normaliseElements,
  penaltyRateBasisOf,
  penaltyUnitOf,
  type PenaltyRateBasis,
  type PenaltyUnit,
} from '../contracts/penalties';
import {
  qpEvents,
  qpRules,
  pricingKinds,
  type PricingKind,
  type QpEvent,
  type QpRule,
} from '../contracts/contracts';

export interface ChargeDraftLine {
  name: string;
  /** Negative when the charge is deducted, positive when it is added. */
  unitCost: string;
  unitBasis: string;
  currency: string;
}

export interface PricingDraftLine {
  reference: string;
  kind: PricingKind;
  payablePct: string;
  qpRule: QpRule;
  qpN: string;
  qpOffset: string;
  qpMonth: string;
  qpEvent: QpEvent | '';
}

export interface AnalysisDraftLine {
  element: string;
  min: string;
  max: string;
  /** The figure the contract states for the element (guaranteed or typical); empty when it states none. */
  value: string;
}

export interface PenaltyDraftLine {
  /** Element symbols joined by '+': "As", "Pb+Zn". */
  elements: string;
  unit: PenaltyUnit;
  freeLimit: string;
  step: string;
  ratePerStep: string;
  /** Empty means the contract currency. */
  currency: string;
  rateBasis: PenaltyRateBasis;
  rejectionLimit: string;
  /** 'true' or 'false' (a form field is text). */
  proRata: string;
  cap: string;
}

export interface Parsed<T> {
  lines: T[];
  /** One message per line that cannot be read, naming the line. */
  unreadable: string[];
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const plain = (text: string): string =>
  text
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/\s*%$/, '')
    .trim();

function splitLines(
  text: string | null | undefined
): { n: number; parts: string[]; raw: string }[] {
  return (text ?? '')
    .split('\n')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw, i) => ({ n: i + 1, raw, parts: raw.split('|').map((p) => p.trim()) }));
}

/** A charge unit: WMT, DMT, or lb of a payable metal ('lb Ni', 'lb payable Ni'). */
const isUnit = (v: string) => /^[A-Za-z]{2,10}(\s+payable)?(\s+[A-Za-z]{1,2})?$/.test(v.trim());

export function parseChargeLines(text: string | null | undefined): Parsed<ChargeDraftLine> {
  const out: Parsed<ChargeDraftLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [name = '', cost = '', basis = '', currency = ''] = parts;
    const problem =
      parts.length < 2 || parts.length > 4
        ? 'write "name | unit cost | unit basis | currency"'
        : !name
          ? 'the name is empty'
          : !NUMBER.test(plain(cost).replace(/^\+/, ''))
            ? `unit cost "${cost}" is not a number (negative when deducted, positive when added)`
            : basis && !isUnit(basis)
              ? `unit basis "${basis}" is not a unit such as WMT`
              : currency && !/^[A-Za-z]{3}$/.test(currency)
                ? `currency "${currency}" is not a three-letter code`
                : null;
    if (problem) out.unreadable.push(`Charge line ${n} (${raw}): ${problem}`);
    else {
      out.lines.push({
        name,
        unitCost: plain(cost),
        unitBasis: (basis || 'WMT').toUpperCase(),
        currency: currency.toUpperCase(),
      });
    }
  }
  return out;
}

const INT = /^\d+$/;

/** "2018-12" plus 1 -> "2019-01". */
function addMonths(month: string, offset: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const total = year * 12 + (m - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parsePricingLines(text: string | null | undefined): Parsed<PricingDraftLine> {
  const out: Parsed<PricingDraftLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [reference = '', kind = '', payable = '', rule = '', days = '', offset = '', when = ''] =
      parts;
    const payablePct = plain(payable);
    const lowerWhen = when.toLowerCase();
    let problem: string | null = null;
    if (parts.length < 4 || parts.length > 7) {
      problem =
        'write "reference | kind | payable % | QP rule | n days | M+ | month or event" (the last three may be empty)';
    } else if (!reference) problem = 'the metal reference is empty';
    else if (!(pricingKinds as readonly string[]).includes(kind.toLowerCase())) {
      problem = `kind "${kind}" is not final or provisional`;
    } else if (!NUMBER.test(payablePct) || Number(payablePct) < 0 || Number(payablePct) > 100) {
      problem = `payable % "${payable}" is not a percentage between 0 and 100`;
    } else if (!(qpRules as readonly string[]).includes(rule.toLowerCase())) {
      problem = `QP rule "${rule}" is not one of ${qpRules.join(', ')}`;
    } else if (days && (!INT.test(days) || Number(days) < 1 || Number(days) > 31)) {
      problem = `n days "${days}" is not a whole number from 1 to 31`;
    } else if (rule.toLowerCase() === 'first_n_business_days' && !days) {
      problem = 'the rule first_n_business_days needs n days';
    } else if (offset && (!INT.test(offset) || Number(offset) > 24)) {
      problem = `M+ "${offset}" is not a whole number of months`;
    } else if (when && !MONTH.test(when) && !(qpEvents as readonly string[]).includes(lowerWhen)) {
      problem = `"${when}" is neither a month (YYYY-MM) nor an event (${qpEvents.join(', ')})`;
    } else if (rule.toLowerCase() === 'fixed_month' && !MONTH.test(when)) {
      problem = 'the rule fixed_month needs the month (YYYY-MM)';
    } else if (rule.toLowerCase() === 'first_n_business_days' && MONTH.test(when)) {
      // The contract keeps a month only for fixed_month and month_average: this month would be dropped on confirm.
      problem =
        'a month cannot be stored with first_n_business_days: write the event (holding_title_certificate or delivery) as the last part and put the event month in expectedDeliveryMonth';
    }
    if (problem) out.unreadable.push(`Pricing line ${n} (${raw}): ${problem}`);
    else {
      const month = MONTH.test(when) ? when : '';
      // A month average of a named month (plus M+) keeps month_average as its calculation (bug 6b1f1136):
      // the month is the month part, with M+ added to it, so M+ is left empty; fixed_month only when the
      // line says fixed_month.
      const fixed = rule.toLowerCase() === 'month_average' && month !== '';
      out.lines.push({
        reference,
        kind: kind.toLowerCase() as PricingKind,
        payablePct,
        qpRule: rule.toLowerCase() as QpRule,
        qpN: days,
        qpOffset: fixed ? '' : offset,
        qpMonth: fixed ? addMonths(month, offset ? Number(offset) : 0) : month,
        qpEvent: (qpEvents as readonly string[]).includes(lowerWhen) ? (lowerWhen as QpEvent) : '',
      });
    }
  }
  return out;
}

/** "ni" -> "Ni", "moisture" / "water" / "h2o" -> "H2O". */
export function elementSymbol(text: string): string {
  const t = text.trim();
  if (/^(h2o|moisture|water)$/i.test(t)) return 'H2O';
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

export function parseAnalysisLines(text: string | null | undefined): Parsed<AnalysisDraftLine> {
  const out: Parsed<AnalysisDraftLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [element = '', min = '', max = '', value = ''] = parts;
    const lo = plain(min);
    const hi = plain(max);
    const val = plain(value);
    const pct = (v: string) => NUMBER.test(v) && Number(v) >= 0 && Number(v) <= 100;
    const problem =
      parts.length < 2 || parts.length > 4
        ? 'write "element | min % | max % | value %" (limits and value may be empty)'
        : !/^[A-Za-z][A-Za-z0-9]{0,9}$/.test(element)
          ? `element "${element}" is not a symbol such as Ni or H2O`
          : !lo && !hi && !val
            ? 'give a minimum, a maximum, a value or more'
            : (lo && !pct(lo)) || (hi && !pct(hi)) || (val && !pct(val))
              ? 'limits and value are percentages between 0 and 100'
              : lo && hi && Number(lo) > Number(hi)
                ? 'the minimum is above the maximum'
                : null;
    if (problem) out.unreadable.push(`Analysis line ${n} (${raw}): ${problem}`);
    else out.lines.push({ element: elementSymbol(element), min: lo, max: hi, value: val });
  }
  return out;
}

const UNSIGNED = /^\d+(\.\d+)?$/;
const YES = /^(yes|true|y|pro rata)$/i;
const NO = /^(no|false|n|)$/i;

/** One penalty line: `elements | unit | free limit | step | rate per step | currency | rate basis | rejection limit | pro rata | cap`. */
export function parsePenaltyLines(text: string | null | undefined): Parsed<PenaltyDraftLine> {
  const out: Parsed<PenaltyDraftLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [
      elementText = '',
      unitText = '',
      free = '',
      step = '',
      rate = '',
      currency = '',
      basisText = '',
      reject = '',
      proRata = '',
      cap = '',
    ] = parts;
    const elements = normaliseElements(elementText);
    const unit = penaltyUnitOf(unitText);
    const rateBasis = basisText ? penaltyRateBasisOf(basisText) : 'dmt';
    const [freeLimit, stepSize, ratePerStep, rejectionLimit, capValue] = [
      free,
      step,
      rate,
      reject,
      cap,
    ].map(plain);
    const problem =
      parts.length < 5 || parts.length > 10
        ? 'write "elements | unit | free limit | step | rate per step | currency | rate basis | rejection limit | pro rata | cap" (the last five may be empty)'
        : !elements
          ? `elements "${elementText}" is not an element symbol such as As, or a sum such as Pb+Zn`
          : !unit
            ? `unit "${unitText}" is not %, ppm or g/dmt`
            : !UNSIGNED.test(freeLimit ?? '')
              ? `free limit "${free}" is not a number`
              : !UNSIGNED.test(stepSize ?? '') || Number(stepSize) <= 0
                ? `step "${step}" is not a number above 0`
                : !UNSIGNED.test(ratePerStep ?? '')
                  ? `rate per step "${rate}" is not a number`
                  : currency && !/^[A-Za-z]{3}$/.test(currency)
                    ? `currency "${currency}" is not a three-letter code`
                    : !rateBasis
                      ? `rate basis "${basisText}" is not dmt or wmt`
                      : rejectionLimit &&
                          (!UNSIGNED.test(rejectionLimit) ||
                            Number(rejectionLimit) <= Number(freeLimit))
                        ? `rejection limit "${reject}" is not a number above the free limit`
                        : !YES.test(proRata) && !NO.test(proRata)
                          ? `pro rata "${proRata}" is not yes or no`
                          : capValue && !UNSIGNED.test(capValue)
                            ? `cap "${cap}" is not a number`
                            : null;
    if (problem || !elements || !unit || !rateBasis) {
      out.unreadable.push(`Penalty line ${n} (${raw}): ${problem ?? 'cannot be read'}`);
    } else {
      out.lines.push({
        elements,
        unit,
        freeLimit: freeLimit ?? '',
        step: stepSize ?? '',
        ratePerStep: ratePerStep ?? '',
        currency: currency.toUpperCase(),
        rateBasis,
        rejectionLimit: rejectionLimit ?? '',
        proRata: YES.test(proRata) ? 'true' : 'false',
        cap: capValue ?? '',
      });
    }
  }
  return out;
}

export function formatPenaltyLines(lines: readonly PenaltyDraftLine[]): string {
  return lines
    .map((l) =>
      [
        l.elements,
        l.unit === 'pct' ? '%' : l.unit === 'g_per_dmt' ? 'g/dmt' : l.unit,
        l.freeLimit,
        l.step,
        l.ratePerStep,
        l.currency,
        l.rateBasis,
        l.rejectionLimit,
        l.proRata === 'true' ? 'yes' : 'no',
        l.cap,
      ]
        .join(' | ')
        .trimEnd()
    )
    .join('\n');
}

export function formatChargeLines(lines: readonly ChargeDraftLine[]): string {
  return lines.map((l) => [l.name, l.unitCost, l.unitBasis, l.currency].join(' | ')).join('\n');
}

export function formatPricingLines(lines: readonly PricingDraftLine[]): string {
  return lines
    .map((l) =>
      [l.reference, l.kind, l.payablePct, l.qpRule, l.qpN, l.qpOffset, l.qpEvent || l.qpMonth]
        .join(' | ')
        .trimEnd()
    )
    .join('\n');
}

export function formatAnalysisLines(lines: readonly AnalysisDraftLine[]): string {
  return lines
    .map((l) => [l.element, l.min, l.max, l.value].join(' | ').replace(/( \| )+$/, ''))
    .join('\n');
}

export const quantityBasisWords: Record<string, string> = {
  wet_product: 'wet_product',
  'wet product': 'wet_product',
  wmt: 'wet_product',
  nww: 'wet_product',
  dry_product: 'dry_product',
  'dry product': 'dry_product',
  dmt: 'dry_product',
  ndw: 'dry_product',
  contained_metal: 'contained_metal',
  'contained metal': 'contained_metal',
  contained: 'contained_metal',
};

/** "contained metal" / "WMT" -> the basis id; '' when it is not one. */
export function quantityBasisOf(text: string | null | undefined): string {
  return quantityBasisWords[(text ?? '').trim().toLowerCase()] ?? '';
}

export function toleranceHolderOf(text: string | null | undefined): string {
  const t = (text ?? '').trim().toLowerCase();
  return t === 'buyer' || t === 'seller' ? t : '';
}

/** The metals of the rows that have no final line: each metal needs one, a provisional line is optional. */
export function metalsWithoutFinal(rows: readonly { metal: string; kind: string }[]): string[] {
  const metals = [...new Set(rows.map((r) => r.metal).filter(Boolean))];
  return metals.filter((m) => !rows.some((r) => r.metal === m && r.kind === 'final'));
}

export function finalLineMessage(metals: readonly string[]): string {
  return `Each metal needs a final pricing line (a provisional line is optional). Missing for: ${metals.join(', ')}.`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What is wrong with the contract-specific fields of a draft, as one message each. The line fields are
 * checked line by line; plain fields only when they hold a value (null is "the document does not say").
 */
export function contractDraftProblems(get: (name: string) => string | null | undefined): string[] {
  const problems: string[] = [];
  const v = (name: string) => get(name)?.trim() || '';
  const check = (name: string, ok: (value: string) => boolean, expected: string) => {
    const value = v(name);
    if (value && !ok(value)) problems.push(`${name}: "${value}" is not ${expected}`);
  };
  for (const name of ['startDate', 'endDate', 'deliveryDate']) {
    check(name, (x) => ISO_DATE.test(x), 'a date (YYYY-MM-DD)');
  }
  for (const name of ['expectedDeliveryMonth', 'expectedShipmentMonth']) {
    check(name, (x) => MONTH.test(x), 'a month (YYYY-MM)');
  }
  check(
    'quantityBasis',
    (x) => quantityBasisOf(x) !== '',
    'wet_product, dry_product or contained_metal'
  );
  check('toleranceOption', (x) => toleranceHolderOf(x) !== '', 'buyer or seller');
  for (const name of ['tolerancePct', 'provisionalPct']) {
    check(
      name,
      (x) => NUMBER.test(plain(x)) && Number(plain(x)) >= 0 && Number(plain(x)) <= 100,
      'a percentage'
    );
  }
  for (const name of ['paymentDaysProvisional', 'paymentDaysFinal']) {
    check(name, (x) => INT.test(x), 'a whole number of days');
  }
  if (quantityBasisOf(v('quantityBasis')) === 'contained_metal' && !v('quantityBasisElement')) {
    problems.push('quantityBasisElement: give the element when the basis is contained_metal');
  }
  problems.push(
    ...parseChargeLines(get('charges')).unreadable.map((m) => `charges: ${m}`),
    ...parsePricingLines(get('pricingLines')).unreadable.map((m) => `pricingLines: ${m}`),
    ...parseAnalysisLines(get('contractualAnalysis')).unreadable.map(
      (m) => `contractualAnalysis: ${m}`
    ),
    ...parsePenaltyLines(get('penalties')).unreadable.map((m) => `penalties: ${m}`)
  );
  return problems;
}

/** A short unique charge code (at most 10 letters) from a charge's name: "Shipping and handling" -> "SH". */
export function chargeCodes(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const words = name.split(/[^A-Za-z0-9]+/).filter((w) => w && !/^(and|of|the)$/i.test(w));
    const base =
      (words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? 'CHARGE'))
        .toUpperCase()
        .slice(0, 8) || 'CHARGE';
    let code = base;
    for (let i = 2; used.has(code); i++) code = `${base}${i}`;
    used.add(code);
    return code;
  });
}
