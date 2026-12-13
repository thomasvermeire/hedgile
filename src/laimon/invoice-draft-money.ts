/**
 * The money blocks of a provisional or final invoice draft (browser-safe, pure, decimal strings only).
 * Like the contract draft, a repeatable field is one text with one row per line and `|` between the parts:
 *
 *   metalLines:  metal | price unit | unit price | payable % | payable amount     Ni | $/MT | 8015.00000 | 70.00 | 2062642.65
 *   chargeLines: name | unit basis | rate | amount | on final                      Shipping & Handling | $/WMT | 80.00000 | -146149.76 |
 *                                                                                  Delivery costs | | | | final
 *
 * Amounts are copied as printed with the thousands separators removed; an amount printed in brackets is
 * negative ("(146,149.76)" -> "-146149.76"). Nothing here decides a business rule or does arithmetic.
 */

export interface MetalMoneyLine {
  metal: string;
  priceUnit: string;
  unitPrice: string;
  payablePct: string;
  payableAmount: string;
}

export interface ChargeMoneyLine {
  name: string;
  unitBasis: string;
  rate: string;
  /** Empty for a line settled on the final invoice. */
  amount: string;
  onFinal: boolean;
}

export interface MoneyParsed<T> {
  lines: T[];
  unreadable: string[];
}

export const MONEY_FIELDS = [
  'metalLines',
  'chargeLines',
  'totalValue',
  'provisionalPct',
  'provisionalAmountDue',
] as const;

const DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * An amount as printed -> a plain decimal string: thousands separators and a currency sign removed, brackets
 * mean negative ("(146,149.76)" -> "-146149.76"), a leading minus is kept. null when it is not a number.
 */
export function amountText(text: string | null | undefined): string | null {
  let t = (text ?? '').trim();
  if (!t) return null;
  let negative = false;
  const bracket = /^\((.*)\)$/.exec(t);
  if (bracket) {
    negative = true;
    t = (bracket[1] ?? '').trim();
  }
  t = t
    .replace(/^[+-]?\s*[$€£]\s*|^[$€£]\s*/, (m) => (m.trim().startsWith('-') ? '-' : ''))
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/\s+/g, '');
  if (t.startsWith('+')) t = t.slice(1);
  if (!DECIMAL.test(t)) return null;
  if (negative) {
    if (t.startsWith('-')) return null;
    return /^0+(\.0+)?$/.test(t) ? t : `-${t}`;
  }
  return t;
}

/** "70.00%" / "90" -> "70.00" / "90"; null when it is not a percentage between 0 and 100. */
export function percentText(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/\s*%\s*$/, '');
  const n = amountText(t);
  return n !== null && !n.startsWith('-') && Number(n) <= 100 ? n : null;
}

const UNIT = /^[A-Za-z$€£]{0,3}\/[A-Za-z]{1,8}$/;

function splitLines(text: string | null | undefined) {
  return (text ?? '')
    .split('\n')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw, i) => ({ n: i + 1, raw, parts: raw.split('|').map((p) => p.trim()) }));
}

export function parseMetalLines(text: string | null | undefined): MoneyParsed<MetalMoneyLine> {
  const out: MoneyParsed<MetalMoneyLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [metal = '', unit = '', price = '', pct = '', amount = ''] = parts;
    const unitPrice = amountText(price);
    const payablePct = percentText(pct);
    const payableAmount = amountText(amount);
    const problem =
      parts.length !== 5
        ? 'write "metal | price unit | unit price | payable % | payable amount"'
        : !metal
          ? 'the metal is empty'
          : !UNIT.test(unit)
            ? `price unit "${unit}" is not a unit such as $/MT or $/lb`
            : unitPrice === null || unitPrice.startsWith('-')
              ? `unit price "${price}" is not a number`
              : payablePct === null
                ? `payable % "${pct}" is not a percentage`
                : payableAmount === null
                  ? `payable amount "${amount}" is not an amount`
                  : null;
    if (problem) out.unreadable.push(`Metal line ${n} (${raw}): ${problem}`);
    else
      out.lines.push({
        metal,
        priceUnit: unit,
        unitPrice: unitPrice!,
        payablePct: payablePct!,
        payableAmount: payableAmount!,
      });
  }
  return out;
}

export function parseChargeMoneyLines(
  text: string | null | undefined
): MoneyParsed<ChargeMoneyLine> {
  const out: MoneyParsed<ChargeMoneyLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [name = '', basis = '', rate = '', amount = '', flag = ''] = parts;
    const onFinal = flag.toLowerCase() === 'final';
    const rateText = amountText(rate);
    const amountValue = amountText(amount);
    const problem =
      parts.length !== 5
        ? 'write "name | unit basis | rate | amount | on final"'
        : !name
          ? 'the name is empty'
          : flag && !onFinal
            ? `the last part is "final" or empty, not "${flag}"`
            : basis && !UNIT.test(basis)
              ? `unit basis "${basis}" is not a unit such as $/WMT`
              : rate && rateText === null
                ? `rate "${rate}" is not a number`
                : onFinal && amount
                  ? 'a line settled on the final invoice has no amount'
                  : !onFinal && amountValue === null
                    ? `amount "${amount}" is not an amount (leave it empty and write final when it is settled on the final invoice)`
                    : null;
    if (problem) out.unreadable.push(`Charge line ${n} (${raw}): ${problem}`);
    else
      out.lines.push({
        name,
        unitBasis: basis,
        rate: rateText ?? '',
        amount: onFinal ? '' : amountValue!,
        onFinal,
      });
  }
  return out;
}

export function formatMetalLines(lines: readonly MetalMoneyLine[]): string {
  return lines
    .map((l) => [l.metal, l.priceUnit, l.unitPrice, l.payablePct, l.payableAmount].join(' | '))
    .join('\n');
}

export function formatChargeMoneyLines(lines: readonly ChargeMoneyLine[]): string {
  return lines
    .map((l) =>
      [l.name, l.unitBasis, l.rate, l.amount, l.onFinal ? 'final' : ''].join(' | ').trimEnd()
    )
    .join('\n');
}

/**
 * What is wrong with the money fields of an invoice draft, one message each naming the field and line.
 * Totals are checked only when they hold a value (null is "the document does not say").
 */
export function invoiceMoneyProblems(get: (name: string) => string | null | undefined): string[] {
  const v = (name: string) => get(name)?.trim() || '';
  const problems = [
    ...parseMetalLines(get('metalLines')).unreadable.map((m) => `metalLines: ${m}`),
    ...parseChargeMoneyLines(get('chargeLines')).unreadable.map((m) => `chargeLines: ${m}`),
  ];
  for (const name of ['totalValue', 'provisionalAmountDue']) {
    if (v(name) && amountText(v(name)) === null)
      problems.push(`${name}: "${v(name)}" is not an amount`);
  }
  if (v('provisionalPct') && percentText(v('provisionalPct')) === null) {
    problems.push(`provisionalPct: "${v('provisionalPct')}" is not a percentage`);
  }
  return problems;
}

/** The money fields rewritten in their canonical form (plain decimals, bracket amounts negative). */
export function normaliseMoneyValue(name: string, value: string): string {
  switch (name) {
    case 'metalLines': {
      const p = parseMetalLines(value);
      return p.unreadable.length ? value : formatMetalLines(p.lines);
    }
    case 'chargeLines': {
      const p = parseChargeMoneyLines(value);
      return p.unreadable.length ? value : formatChargeMoneyLines(p.lines);
    }
    case 'totalValue':
    case 'provisionalAmountDue':
      return amountText(value) ?? value;
    case 'provisionalPct':
      return percentText(value) ?? value;
    default:
      return value;
  }
}
