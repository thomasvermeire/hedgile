import { z } from 'zod';
import { amount, decimalString, TIE_RULES, type TieRule } from './decimal';

/** Browser-safe input rules for Settings > Units of measure (the data access is settings.server.ts). */

/** A conversion factor: units per 1 kg, an exact decimal text above zero (never a float). */
export const factorInput = decimalString.refine(
  (v) => {
    // Text that is not a decimal already failed above with its own message.
    try {
      return amount(v).num > 0n;
    } catch {
      return true;
    }
  },
  { message: 'The factor must be above 0' }
);

export const unitCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9]{0,9}$/, 'Use 1 to 10 letters or digits, starting with a letter, e.g. st');

export const unitName = z.string().trim().min(1, 'Enter a name').max(40);

export const newUnitInput = z.object({ code: unitCode, name: unitName, factor: factorInput });
export type NewUnitInput = z.infer<typeof newUnitInput>;

/** The factors being saved, one per unit code. kg (the base) may only be sent as 1. */
export const conversionsInput = z.object({
  units: z.array(z.object({ code: unitCode, factor: factorInput })).min(1),
});
export type ConversionsInput = z.infer<typeof conversionsInput>;

const decimalsInput = z
  .preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z
      .string()
      .trim()
      .regex(/^[0-8]$/, 'Enter a whole number from 0 to 8')
  )
  .transform(Number);

export const roundingInput = z.object({
  valueDecimals: decimalsInput,
  quantityDecimals: decimalsInput,
  tie: z.enum(TIE_RULES as [TieRule, ...TieRule[]], {
    error: 'Choose half up, half even or half down',
  }),
});
export type RoundingInput = z.infer<typeof roundingInput>;

export const tieLabels: Record<TieRule, string> = {
  half_up: 'Half up (away from zero)',
  half_even: 'Half even (to the even digit)',
  half_down: 'Half down (towards zero)',
};

/** One unit of an organisation's conversion table, as the page shows it. */
export interface UnitRow {
  code: string;
  name: string;
  factor: string;
  /** kg: the base unit, factor 1, cannot be edited. */
  base: boolean;
}

/** One entry of Recent changes, from the audit trail (who, when, old and new value). */
export interface UnitChange {
  id: string;
  at: string;
  action: string;
  objectId: string | null;
  userName: string | null;
  userEmail: string | null;
  details: Record<string, unknown> | null;
}

export const BASE_UNIT = 'kg';

export const defaultUnitRows: UnitRow[] = [
  { code: 'kg', name: 'Kilogram', factor: '1', base: true },
  { code: 'lb', name: 'Pound', factor: '2.20462262', base: false },
  { code: 'mt', name: 'Metric tonne', factor: '0.001', base: false },
];
