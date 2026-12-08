import { Hono } from 'hono';
import { z } from 'zod';
import { badRequest } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';
import { factorInput, newUnitInput, roundingInput, unitCode } from '../units/inputs.js';
import {
  addUnit,
  getRoundingRules,
  listUnitChanges,
  listUnits,
  saveConversions,
  saveRounding,
  UnitInputError,
} from '../units/settings.server.js';

const api = new Hono<AppEnv>();

const conversionsBody = z.object({
  units: z.array(z.object({ code: z.string(), factor: z.string() })).min(1),
});

/** The units with their factors, the rounding rules, Recent changes and whether the caller is an admin. */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  return c.json({
    units: await listUnits(tenant),
    rounding: await getRoundingRules(tenant),
    changes: await listUnitChanges(tenant),
    isAdmin: tenant.role === 'admin',
  });
});

/**
 * Admin only (403 otherwise). Body `{ units: [{ code, factor }] }`: the factors per 1 kg as text.
 * 400 with one message per unit code when a factor is zero, negative or not a number, or when kg
 * (the base unit) is sent with another factor.
 */
api.put('/conversions', async (c) => {
  const body = await parseJson(c, conversionsBody);
  const issues: Record<string, string> = {};
  const units: { code: string; factor: string }[] = [];
  for (const row of body.units) {
    const factor = factorInput.safeParse(row.factor);
    if (!factor.success) {
      issues[row.code] = factor.error.issues[0]?.message ?? 'Invalid factor';
    } else {
      units.push({ code: unitCode.parse(row.code), factor: factor.data });
    }
  }
  if (Object.keys(issues).length > 0) {
    return c.json({ error: 'invalid', issues }, 400);
  }
  try {
    await saveConversions(c.var.tenant, { units });
  } catch (error) {
    if (error instanceof UnitInputError) badRequest(error.field, error.message);
    throw error;
  }
  return c.json({ ok: true });
});

/** Admin only. Body `{ code, name, factor }`; 201. 400 on the field when the unit already exists. */
api.post('/', async (c) => {
  const input = await parseJson(c, newUnitInput);
  try {
    await addUnit(c.var.tenant, input);
  } catch (error) {
    if (error instanceof UnitInputError) badRequest(error.field, error.message);
    throw error;
  }
  return c.json({ ok: true }, 201);
});

/** Admin only. Body `{ valueDecimals, quantityDecimals, tie }` (decimals 0 to 8; half_up, half_even, half_down). */
api.put('/rounding', async (c) => {
  const input = await parseJson(c, roundingInput);
  return c.json({ rounding: await saveRounding(c.var.tenant, input) });
});

export default api;
