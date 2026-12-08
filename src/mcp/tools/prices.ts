import { z } from 'zod';
import { findElement } from '../../books/elements.js';
import { listActiveReferences } from '../../master-data/references.server.js';
import { isIsoDate } from '../../posting/dates.js';
import { priceFromKg, priceUnitLabel } from '../../prices/price-units.js';
import { getPriceReference, priceOn } from '../../prices/prices.server.js';
import { urls } from '../urls.js';
import { organisationTool, ToolError } from './types.js';

/** `Ni` or `nickel` or `Nickel` -> the metal's name in lower case. */
function metalName(asked: string): string {
  const element = findElement(
    asked.trim().charAt(0).toUpperCase() + asked.trim().slice(1).toLowerCase()
  );
  return (element?.name ?? asked).trim().toLowerCase();
}

export const getPrices = organisationTool({
  name: 'get_prices',
  title: 'Metal prices on a date',
  description:
    'The market price of a metal (name or symbol, e.g. Nickel or Ni, Cobalt or Co) on a date, one entry per active reference of that metal (e.g. LME Nickel Cash). status is KNOWN when the reference published a price for that date, LAST_KNOWN when an earlier price stands in for it (priceDate says which), and null when no price is known, with value and valueUsdPerKg null (never 0). value is in the reference unit (USD/t, USD/lb or USD/kg); valueUsdPerKg is the stored exact USD/kg. Without a metal, every active reference is returned.',
  readOnly: true,
  input: z.object({
    date: z.string().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    metal: z.string().trim().min(1).optional().describe('Metal name or symbol, e.g. Ni.'),
    referenceId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('One reference, from an earlier answer.'),
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    let references = await listActiveReferences(ctx.tenant);
    if (input.referenceId) {
      references = references.filter((r) => r.id === input.referenceId);
      if (references.length === 0)
        throw new ToolError(`There is no active reference ${input.referenceId}`);
    } else if (input.metal) {
      const wanted = metalName(input.metal);
      references = references.filter((r) => r.metal.toLowerCase() === wanted);
      if (references.length === 0) {
        const all = (await listActiveReferences(ctx.tenant)).map((r) => r.metal);
        throw new ToolError(
          `No active price reference for ${input.metal}. Metals with a reference: ${[...new Set(all)].join(', ') || 'none'}.`
        );
      }
    }
    const prices = await Promise.all(
      references.map(async (r) => {
        const reference = await getPriceReference(ctx.tenant, r.id);
        if (!reference) return null;
        const price = await priceOn(ctx.tenant, r.id, input.date);
        return {
          referenceId: r.id,
          reference: r.name,
          metal: r.metal,
          source: r.source,
          date: input.date,
          status: price?.status ?? null,
          priceDate: price?.date ?? null,
          unit: priceUnitLabel(reference.unit),
          value: price ? priceFromKg(price.value, reference.unit) : null,
          valueUsdPerKg: price?.value ?? null,
          url: link.metalReference(r.id),
        };
      })
    );
    return { date: input.date, prices: prices.filter((p) => p !== null) };
  },
});
