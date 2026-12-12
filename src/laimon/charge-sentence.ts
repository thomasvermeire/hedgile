import { amount, sub, toDecimalString, type Amount } from '../units/decimal';

/**
 * How the review screen words a charge line (browser-safe, pure). The draft reads a deduction as a
 * negative unit cost and an addition as a positive one; the screen shows that as an Effect and a
 * positive Amount, and posts the signed cost again, so the confirm body is the same as before.
 */

export type ChargeEffect = 'deduct' | 'add';

export const effectLabels: Record<ChargeEffect, string> = {
  deduct: '− Deduct',
  add: '+ Add',
};

const NUMBER = /^[-+]?\d+(\.\d+)?$/;

function parse(text: string | undefined): Amount | null {
  const clean = (text ?? '').trim().replace(/^\+/, '');
  return NUMBER.test(clean) ? amount(clean) : null;
}

/** The effect a signed unit cost stands for; empty when there is no number yet. */
export function effectOf(unitCost: string | undefined): ChargeEffect | '' {
  const cost = parse(unitCost);
  if (!cost) return '';
  return cost.num < 0n ? 'deduct' : 'add';
}

/** The size of a cost without its sign, with at least two decimals ("35.00"); as typed when it is not a number. */
export function amountOf(unitCost: string | undefined): string {
  const text = (unitCost ?? '').trim();
  const cost = parse(text);
  if (!cost) return text;
  const unsigned = text.replace(/^[-+]/, '');
  const decimals = unsigned.split('.')[1]?.length ?? 0;
  const size = cost.num < 0n ? { num: -cost.num, den: cost.den } : cost;
  return toDecimalString(size, Math.max(2, decimals));
}

/** The signed unit cost to post for an effect and an amount; a blank amount stays blank. */
export function signedCost(effect: ChargeEffect, size: string): string {
  const text = size.trim().replace(/^[-+]/, '');
  if (!text) return '';
  return effect === 'deduct' ? `-${text}` : text;
}

export interface ChargeValues {
  effect: ChargeEffect | '';
  amount: string;
  currency: string;
  basis: string;
}

/** "deduct 35.00 USD per WMT"; what is not filled in yet is left out. */
export function chargeSentence(v: ChargeValues): string {
  const size = v.amount.trim();
  if (!v.effect || !size) return '';
  const money = [Number.isNaN(Number(size)) ? size : amountOf(size), v.currency.trim()]
    .filter(Boolean)
    .join(' ');
  const basis = v.basis.trim();
  return [v.effect, money, basis ? `per ${basis}` : ''].filter(Boolean).join(' ');
}

export interface ChargeTotal {
  basis: string;
  currency: string;
  /** What the lines take off the value per unit of the basis; negative when additions are larger. */
  deducted: string;
}

/** The net deduction per basis and currency over the lines that have a readable cost, in first-seen order. */
export function chargeTotals(
  lines: readonly { unitCost: string; unitBasis: string; currency: string }[]
): ChargeTotal[] {
  const groups = new Map<
    string,
    { basis: string; currency: string; sum: Amount; places: number }
  >();
  for (const line of lines) {
    const cost = parse(line.unitCost);
    if (!cost) continue;
    const basis = line.unitBasis.trim();
    const currency = line.currency.trim();
    const key = `${basis.toLowerCase()}|${currency.toUpperCase()}`;
    const group = groups.get(key) ?? { basis, currency, sum: amount('0'), places: 2 };
    group.places = Math.max(group.places, line.unitCost.trim().split('.')[1]?.length ?? 0);
    // a deduction counts in, an addition counts out
    group.sum = sub(group.sum, cost);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({
    basis: g.basis,
    currency: g.currency,
    deducted: toDecimalString(g.sum, g.places),
  }));
}

/** "Total deductions per WMT: 115.00 USD"; "Total additions ..." when the additions are larger. */
export function totalText(total: ChargeTotal): string {
  const negative = total.deducted.startsWith('-');
  const size = negative ? total.deducted.slice(1) : total.deducted;
  const money = [size, total.currency].filter(Boolean).join(' ');
  const basis = total.basis ? ` per ${total.basis}` : '';
  return `${negative ? 'Total additions' : 'Total deductions'}${basis}: ${money}`;
}
