import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import analyses from '../api/analyses.js';
import attachments from '../api/attachments.js';
import books from '../api/books.js';
import callOffs from '../api/call-offs.js';
import certificates from '../api/certificates.js';
import checks from '../api/checks.js';
import snapshots from '../api/snapshots.js';
import contracts from '../api/contracts.js';
import documents from '../api/documents.js';
import deliveries from '../api/deliveries.js';
import hedging from '../api/hedging.js';
import invoices from '../api/invoices.js';
import inspectionLots from '../api/inspection-lots.js';
import lots from '../api/lots.js';
import calendars from '../api/calendars.js';
import companies from '../api/companies.js';
import plants from '../api/plants.js';
import currencies from '../api/currencies.js';
import laimon from '../api/laimon.js';
import salesDrafts from '../api/sales-drafts.js';
import marketData from '../api/market-data.js';
import markets from '../api/markets.js';
import materials from '../api/materials.js';
import partners from '../api/partners.js';
import parameters from '../api/parameters.js';
import readingRules from '../api/reading-rules.js';
import provenance from '../api/provenance.js';
import qualityStages from '../api/quality-stages.js';
import units from '../api/units.js';
import session from '../api/session.js';
import access from '../api/access.js';
import claude from '../api/claude.js';
import integrations from '../api/integrations.js';
import recentChanges from '../api/recent-changes.js';
import settings from '../api/settings.js';
import valuation from '../api/valuation.js';
import valuationRuns from '../api/valuation-runs.js';
import strategic from '../api/strategic.js';
import authRoutes from '../auth/auth.routes.js';
import { ConfigError, getConfig } from '../config/env.js';
import { neonDb } from '../db/client.js';
import { ForbiddenError } from '../tenancy/tenant.js';
import { ValidationError } from '../utils/validation.js';
import { createLogger } from '../utils/logger.js';
import mcp, { wellKnown } from '../mcp/mcp.routes.js';
import health from './health.js';
import { requireTenant } from './tenant.js';
import { explainCause, isTechnicalFailure } from '../notices/notices.js';
import { createLoggingMailer } from '../mail/mailer.js';
import type { AppEnv, Deps } from './types.js';

/** Zod issues as `{ field: message }` (the first message per field), the shape forms show. */
function issuesOf(issues: readonly { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path.map(String).join('.') || 'form';
    out[field] ??= issue.message;
  }
  return out;
}

const defaultDeps: Deps = {
  db: (env) => neonDb(env.DATABASE_URL),
  fetch: globalThis.fetch.bind(globalThis),
  now: () => new Date(),
  mailer: createLoggingMailer(),
};

/** All signed-in JSON APIs, each behind `requireTenant`. */
function apiApp(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  api.use('*', requireTenant);
  api.route('/session', session);
  api.route('/settings', settings);
  api.route('/access', access);
  api.route('/claude', claude);
  api.route('/integrations', integrations);
  api.route('/recent-changes', recentChanges);
  api.route('/books', books);
  api.route('/markets', markets);
  api.route('/calendars', calendars);
  api.route('/currencies', currencies);
  api.route('/quality-stages', qualityStages);
  api.route('/parameters', parameters);
  api.route('/reading-rules', readingRules);
  api.route('/units', units);
  api.route('/valuation', valuation);
  api.route('/valuation-runs', valuationRuns);
  api.route('/strategic-inventory', strategic);
  api.route('/companies', companies);
  api.route('/materials', materials);
  api.route('/plants', plants);
  api.route('/partners', partners);
  api.route('/contracts', contracts);
  api.route('/call-offs', callOffs);
  api.route('/deliveries', deliveries);
  api.route('/lots', lots);
  api.route('/inspection-lots', inspectionLots);
  api.route('/analyses', analyses);
  api.route('/certificates', certificates);
  api.route('/invoices', invoices);
  api.route('/checks', checks);
  api.route('/documents', documents);
  api.route('/market-data', marketData);
  api.route('/laimon', laimon);
  api.route('/sales-drafts', salesDrafts);
  api.route('/provenance', provenance);
  api.route('/hedging', hedging);
  api.route('/snapshots', snapshots);
  return api;
}

/**
 * The Worker's Hono app. Dependencies (database, outbound fetch, clock) are injectable so tests
 * run the real app against PGlite and a fake LaimonID.
 */
export function createApp(overrides: Partial<Deps> = {}): Hono<AppEnv> {
  const deps: Deps = { ...defaultDeps, ...overrides };
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    let config;
    try {
      config = getConfig(c.env);
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      createLogger('error').error('Hedgile is not configured', { problems: error.problems });
      return c.json({ error: 'config', settings: error.problems.map((p) => p.setting) }, 503);
    }
    c.set('deps', deps);
    c.set('config', config);
    c.set('logger', createLogger(config.LOG_LEVEL));
    c.set('db', deps.db(c.env));
    await next();
    return undefined;
  });

  app.route('/health', health);
  app.route('/auth', authRoutes);
  app.route('/mcp', mcp);
  app.route('/.well-known', wellKnown);
  app.route('/api', apiApp());
  app.use('/attachments/*', requireTenant);
  app.route('/attachments', attachments);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  app.onError((error, c) => {
    if (error instanceof ZodError) {
      return c.json({ error: 'invalid', issues: issuesOf(error.issues) }, 400);
    }
    if (error instanceof ValidationError) {
      return c.json({ error: 'invalid', issues: issuesOf(error.issues) }, 400);
    }
    if (error instanceof ForbiddenError) {
      return c.json({ error: 'forbidden', message: error.message }, 403);
    }
    if (error instanceof HTTPException) return error.getResponse();
    const logger = c.get('logger') ?? createLogger('error');
    logger.error('Unhandled error', {
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
    // Known technical failures (Worker limits, database unreachable) are named, so the cause is visible
    // at once; anything else stays generic (it may hold internal details) and is in the Worker log.
    const raw = error instanceof Error ? error.message : String(error);
    return c.json(
      {
        error: 'internal',
        message: isTechnicalFailure(raw)
          ? explainCause(raw)
          : 'Hedgile could not finish this. The cause is in the Worker log (wrangler tail).',
      },
      500
    );
  });

  return app;
}
