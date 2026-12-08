/**
 * Laimon's side of the sales contract chat: read what the trader said into the essentials. It only
 * reads values the trader stated; the server decides what is missing and what to ask.
 */
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { client, FALLBACK, LaimonDeclinedError, type LaimonDeps } from '../laimon/claude.server.js';
import type { SalesInterpreter } from './sales-drafts.server.js';

const nullableText = z.string().nullable();

/** What Claude fills in. Plain strings here; the server validates every value afterwards. */
export const interpretationSchema = z.object({
  contractNumber: nullableText,
  customerName: nullableText,
  material: nullableText,
  quantityKg: nullableText,
  tolerancePct: nullableText,
  payables: z.array(z.object({ metal: z.string(), pct: z.string() })),
  qpRules: z.array(
    z.object({
      metal: z.string(),
      market: z.string(),
      reference: z.string(),
      type: z.string(),
      formula: z.string(),
    })
  ),
  shippingHandlingPerWmt: nullableText,
  treatmentPerWmt: nullableText,
  deliveryDate: nullableText,
  currency: nullableText,
});

const INSTRUCTIONS = `You are Laimon, filling in a sales contract for a metal trader from what they write in chat.
Read ONLY what the trader states. Use null (or an empty list) for anything they have not said; never guess, compute, convert or reuse values from elsewhere.
- quantityKg: kilograms of product as plain digits (convert nothing: if the unit is not kg, return null).
- tolerancePct: the plus-or-minus tolerance, digits only (no % sign).
- payables: payable percentage per metal, pct as digits only. qpRules: per metal the market (e.g. LME), the reference (e.g. Daily Cash Settlement), the type (AVG) and the quotational period formula as they wrote it.
- shippingHandlingPerWmt and treatmentPerWmt: the charge per wet metric ton as digits only (no sign).
- deliveryDate as YYYY-MM-DD; currency as an ISO code; contractNumber like S118360.
Return the values found in the latest message and the earlier ones, using the captured essentials as context; do not repeat values already captured unless the trader changed them.`;

export function claudeSalesInterpreter(deps: LaimonDeps): SalesInterpreter {
  return {
    async interpret({ messages, essentials }) {
      const response = await client(deps).beta.messages.parse({
        ...FALLBACK,
        model: deps.config.LAIMON_MODEL,
        max_tokens: 4000,
        output_config: { effort: 'low', format: betaZodOutputFormat(interpretationSchema) },
        system: `${INSTRUCTIONS}\nAlready captured: ${JSON.stringify(essentials)}`,
        messages,
      });
      if (response.stop_reason === 'refusal') throw new LaimonDeclinedError();
      if (!response.parsed_output) throw new Error('Laimon returned no readable answer');
      return response.parsed_output;
    },
  };
}
