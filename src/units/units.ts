import { z } from 'zod';
import {
  amount,
  calculate,
  DEFAULT_ROUNDING,
  div,
  mul,
  roundQuantity,
  toDecimalString,
  type Amount,
  type RoundingRules,
} from './decimal';

export { calculate, roundQuantity, roundValue } from './decimal';

/** kg is the base unit; each factor is how many of that unit make 1 kg. */
export const unitsPerKg = {
  kg: '1',
  lb: '2.20462262',
  mt: '0.001',
} as const;

export type Unit = keyof typeof unitsPerKg;
export const units = Object.keys(unitsPerKg) as Unit[];

export const unitSchema = z.enum(['kg', 'lb', 'mt']);

export const conversionInput = z.object({
  quantity: z
    .string()
    .trim()
    .regex(/^-?\d+(\.\d+)?$/, 'Enter a number such as 1250.5'),
  from: unitSchema,
  to: unitSchema,
});

/** Convert via kg with the exact factors. Returns an exact, unrounded Amount. */
export function convert(quantity: Amount, from: Unit, to: Unit): Amount {
  unitSchema.parse(from);
  unitSchema.parse(to);
  if (from === to) return quantity;
  const kg = div(quantity, amount(unitsPerKg[from]));
  return mul(kg, amount(unitsPerKg[to]));
}

/** Parse, convert and round to 5 decimals (the one rounding step), as a plain decimal string. */
export function convertText(input: z.input<typeof conversionInput>): string {
  const { quantity, from, to } = conversionInput.parse(input);
  return toDecimalString(
    calculate(() => convert(amount(quantity), from, to), roundQuantity),
    5
  );
}

/**
 * An organisation's conversion table: unit code -> how many of that unit make 1 kg (exact decimal
 * text). `unitsPerKg` is the default table; the organisation's own is read with
 * `getConversionTable` (units/settings.server.ts).
 */
export type ConversionTable = Readonly<Record<string, string>>;

/** Convert via kg with an organisation's table. Throws a RangeError for a unit it does not have. */
export function convertWith(
  table: ConversionTable,
  quantity: Amount,
  from: string,
  to: string
): Amount {
  const factor = (unit: string): Amount => {
    const text = Object.prototype.hasOwnProperty.call(table, unit) ? table[unit] : undefined;
    if (text === undefined) throw new RangeError(`Unknown unit: ${unit}`);
    return amount(text);
  };
  const fromFactor = factor(from);
  const toFactor = factor(to);
  if (from === to) return quantity;
  return mul(div(quantity, fromFactor), toFactor);
}

/** What the converter and other calculations need from the organisation's settings. */
export interface UnitSettings {
  table: ConversionTable;
  rounding: RoundingRules;
}

export const defaultUnitSettings: UnitSettings = { table: unitsPerKg, rounding: DEFAULT_ROUNDING };

/** The converter's input, with units checked against the organisation's table. */
export const settingsConversionInput = z.object({
  quantity: conversionInput.shape.quantity,
  from: z.string().min(1),
  to: z.string().min(1),
});

/** Parse, convert with the organisation's table and round once, with its quantity rule. */
export function convertTextWith(
  input: z.input<typeof settingsConversionInput>,
  settings: UnitSettings
): string {
  const { quantity, from, to } = settingsConversionInput.parse(input);
  const places = settings.rounding.quantityDecimals;
  return toDecimalString(
    calculate(
      () => convertWith(settings.table, amount(quantity), from, to),
      (a) => roundQuantity(a, settings.rounding)
    ),
    places
  );
}
