import { z } from 'zod';
import { postingDateSchema } from '../posting/dates.js';
import { getTestMode } from '../posting/test-mode.server.js';
import { badRequest } from '../server/http.js';
import type { Tenant } from '../tenancy/tenant.js';
import { DeliveryInputError } from './deliveries.server.js';

/** The JSON body of a request, or undefined when it is not JSON. */
export async function readBody(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/** The body's posting date: empty means today, the future needs test mode (ZodError otherwise). */
export async function postingDateOf(tenant: Tenant, body: unknown): Promise<string> {
  const parsed = z
    .object({ postingDate: postingDateSchema({ testMode: await getTestMode(tenant) }) })
    .parse(body ?? {});
  return parsed.postingDate;
}

/** Run a write; a reference that is not the organisation's (or a closed contract) is a 400. */
export async function guardedWrite<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DeliveryInputError) badRequest(error.field, error.message);
    throw error;
  }
}
