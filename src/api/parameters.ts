import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import {
  getParameter,
  InvalidParameterError,
  InvalidParametersError,
  parameterHistory,
  setParameter,
  setParameters,
} from '../parameters/parameters.server.js';
import {
  isParameterKey,
  parameterDefinitions,
  parameterKeys,
  unitRuleKeys,
} from '../parameters/registry.js';
import { badRequest, notFound } from '../server/http.js';
import type { AppEnv } from '../server/types.js';
import { parseJson } from '../server/validate.js';

const api = new Hono<AppEnv>();

const valuesInput = z.object({
  values: z.record(z.string(), z.union([z.string(), z.number()])),
});
const valueInput = z.object({ value: z.union([z.string(), z.number()]) });

/** Every parameter with its current value (as text) and history, newest change first. */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  const parameters = await Promise.all(
    parameterKeys
      .filter((key) => !unitRuleKeys.includes(key))
      .map(async (key) => {
        const def = parameterDefinitions[key];
        return {
          key,
          label: def.label,
          description: def.description,
          hint: def.hint,
          default: String(def.default),
          unit: def.unit,
          value: String(await getParameter(tenant, key)),
          history: await parameterHistory(tenant, key),
        };
      })
  );
  return c.json({ parameters, isAdmin: tenant.role === 'admin' });
});

/**
 * Admin only. Body `{ values: { <key>: <value> } }`: all values are checked and written in one
 * atomic batch, or none. Invalid ones answer 400 with one message per key.
 */
api.put('/', async (c) => {
  const { values } = await parseJson(c, valuesInput);
  const keys = Object.keys(values);
  const unknownKey = keys.find((key) => !isParameterKey(key) || unitRuleKeys.includes(key));
  if (unknownKey !== undefined) throw notFound('Unknown parameter');
  try {
    const saved = await setParameters(c.var.tenant, values);
    return c.json({ saved });
  } catch (error) {
    if (error instanceof InvalidParametersError) {
      throw new HTTPException(400, {
        res: Response.json({ error: 'invalid', issues: error.issues }, { status: 400 }),
      });
    }
    throw error;
  }
});

/** Admin only. Body `{ value }`; an invalid value answers 400 with the message on the key. */
api.put('/:key', async (c) => {
  const key = c.req.param('key');
  if (!isParameterKey(key)) throw notFound('Unknown parameter');
  const { value } = await parseJson(c, valueInput);
  try {
    const stored = await setParameter(c.var.tenant, key, value);
    return c.json({ key, value: String(stored) });
  } catch (error) {
    if (error instanceof InvalidParameterError) badRequest(error.key, error.message);
    throw error;
  }
});

export default api;
