import { amount, div, roundTo, toDecimalString, type RoundingRules } from './decimal';
import { formatDecimal } from './format';
import { factorInput } from './inputs';
import type { UnitRow } from './inputs';

/** "1 kg = 2.20462262 lb" or "1 mt = 1,000 kg": the factor read back; null for an invalid factor. */
export function meansText(unit: Pick<UnitRow, 'code' | 'factor'>): string | null {
  const parsed = factorInput.safeParse(unit.factor);
  if (!parsed.success) return null;
  const factor = amount(parsed.data);
  if (factor.num >= factor.den) {
    return `1 kg = ${formatDecimal(toDecimalString(factor), { trimZeros: true })} ${unit.code}`;
  }
  const kg = toDecimalString(roundTo(div(amount('1'), factor), 5), 5);
  return `1 ${unit.code} = ${formatDecimal(kg, { trimZeros: true })} kg`;
}

const SAMPLE = '1234.56789';
const TIES = ['2.5', '3.5', '-2.5'];

export interface RoundingExamples {
  value: string;
  quantity: string;
  ties: string[];
}

/** Live examples under the rounding fields; the same rounding the calculations use. */
export function roundingExamples(rules: RoundingRules): RoundingExamples {
  const round = (text: string, places: number) =>
    formatDecimal(toDecimalString(roundTo(amount(text), places, rules.tie), places));
  return {
    value: `${SAMPLE} → ${round(SAMPLE, rules.valueDecimals)}`,
    quantity: `${SAMPLE} → ${round(SAMPLE, rules.quantityDecimals)}`,
    ties: TIES.map((t) => `${t} → ${round(t, 0)}`),
  };
}
