import type { AppConfig } from '../config/env.js';
import type { Mailer } from '../mail/mailer.js';
import type { Db } from '../db/client.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Logger } from '../utils/logger.js';

/**
 * What the server depends on from outside, injectable in tests:
 * the database, outbound fetch (LaimonID, Claude) and the clock.
 */
export interface Deps {
  db: (env: Env) => Db;
  fetch: typeof fetch;
  now: () => Date;
  /** Sends email; the default only logs, because no email provider is configured yet. */
  mailer?: Mailer;
  /** Runs work after the response is sent (the Worker's `waitUntil`); tests queue it and start it themselves. */
  runInBackground?: (task: () => Promise<unknown>) => void;
}

/** Hono's type parameter for every app and sub-app: `new Hono<AppEnv>()`. */
export interface AppEnv {
  Bindings: Env;
  Variables: {
    deps: Deps;
    config: AppConfig;
    db: Db;
    logger: Logger;
    /** Set by `requireTenant` middleware on signed-in routes. */
    tenant: Tenant;
  };
}
