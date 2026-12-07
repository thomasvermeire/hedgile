import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from './types.js';

/** The JSON body parsed with `schema`; a malformed body is a validation failure like any other. */
export async function parseJson<S extends z.ZodType>(
  c: Context<AppEnv>,
  schema: S
): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = undefined;
  }
  return schema.parse(body);
}

/** The query string parsed with `schema` (repeated keys become arrays). */
export function parseQuery<S extends z.ZodType>(c: Context<AppEnv>, schema: S): z.output<S> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URL(c.req.url).searchParams.entries()) {
    const existing = query[key];
    if (existing === undefined) query[key] = value;
    else query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return schema.parse(query);
}

/** A multipart or url-encoded form parsed with `schema`: text fields as strings, files as `File`. */
export async function parseForm<S extends z.ZodType>(
  c: Context<AppEnv>,
  schema: S
): Promise<z.output<S>> {
  let form: FormData | undefined;
  try {
    form = await c.req.formData();
  } catch {
    form = undefined;
  }
  const fields: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const [key, value] of form?.entries() ?? []) {
    const existing = fields[key];
    if (existing === undefined) fields[key] = value;
    else fields[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return schema.parse(fields);
}
