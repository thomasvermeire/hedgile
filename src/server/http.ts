import { HTTPException } from 'hono/http-exception';

/** Throw a 404 with the API's JSON body `{ error: 'not_found' }`. */
export function notFound(message?: string): never {
  const body = message ? { error: 'not_found', message } : { error: 'not_found' };
  throw new HTTPException(404, { res: Response.json(body, { status: 404 }) });
}

/** Throw a 400 shaped like a Zod failure, so forms show it next to the field. */
export function badRequest(field: string, message: string): never {
  throw new HTTPException(400, {
    res: Response.json({ error: 'invalid', issues: { [field]: message } }, { status: 400 }),
  });
}
