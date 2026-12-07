import { z } from 'zod';
import { currencyCodes, uomValues } from './lists.js';

const optionalDate = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

export const periodInput = z.object({
  status: z.enum(['active', 'inactive'], 'Choose active or inactive'),
  validFrom: z.string().trim().min(1, 'Enter a start date'),
  validTo: optionalDate,
});

export const unitsInput = z.object({
  baseUom: z.enum(uomValues as [string, ...string[]], 'Choose a unit of measure'),
  baseCurrency: z.enum(currencyCodes as [string, ...string[]], 'Choose a currency'),
});
export type UnitsInput = z.infer<typeof unitsInput>;
