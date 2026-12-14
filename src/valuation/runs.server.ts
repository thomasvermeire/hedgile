/**
 * Valuation runs: a revaluation of the hedging lines on any date, saved as a simulation.
 *
 * "Asynchronous" on a Worker means no long-lived thread: `startRun` only writes the run record (status
 * `queued`) and returns; `processRun` does the work in steps and can be handed to `waitUntil` or called
 * again by a poll of the browser (`POST /api/valuation-runs/:id/process`). It claims the run atomically
 * (queued, or running with a heartbeat older than a minute), classifies every hedging line, writes the lines
 * in chunks while counting the progress, and ends with the closing rates, the provenance of every Metal Report figure and the status
 * `done` in one batch. A failure leaves status `failed` with its message.
 *
 * Only what is posted on or before the run date counts: contracts, pricing lines, hedging lines, lots,
 * deliveries and quotes. Business rules only: no Hono, no React.
 */
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { add, amount, toDecimalString } from '../units/decimal.js';
import { getCompany, listCompanies } from '../master-data/companies.server.js';
import { today as todayDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { createLogger } from '../utils/logger.js';
import {
  classifyLine,
  MissingClosingPriceError,
  type PriceBook,
  type RunLine,
  type SourceLine,
} from './lines.js';
import { isSupportedMethod, SUPPORTED_METHODS } from './method.js';
import { strategicReportInputs } from '../strategic/report-inputs.server.js';
import { buildMetalReport, type MetalReport } from './report.js';
import { explainCause } from '../notices/notices.js';
import { readContractPenalties } from '../contracts/penalty-engine.server.js';
import type { RunPenalty } from './penalties.js';
import { startRunInput, type RunScope, type StartRunInput, type ValuationRun } from './runs.js';

/** A running run whose heartbeat is older than this is taken over by the next `processRun`. */
export const STALE_AFTER_MS = 60_000;
const DEFAULT_CHUNK = 100;
/**
 * At most this many chunks by default, whatever the number of lines: each chunk is one database call, and
 * on Cloudflare every database call of a request (work in `waitUntil` included) counts towards the Worker's
 * subrequest limit (50 per request on the free plan), so the run's calls must not grow with the book.
 */
export const MAX_CHUNKS = 10;

/** A run that cannot be started as asked; `field` is the form field the message belongs to. */
export class RunInputError extends Error {
  constructor(
    readonly field: string,
    message: string
  ) {
    super(message);
    this.name = 'RunInputError';
  }
}

export class RunNotFoundError extends Error {
  constructor(id: string) {
    super(`Valuation run ${id} not found`);
    this.name = 'RunNotFoundError';
  }
}

// --- reads ------------------------------------------------------------------------------------

interface RunRow extends Omit<ValuationRun, 'scope'> {
  scope: unknown;
}

const runSelect = `SELECT r.id, r.number, r.run_date AS "runDate", r.status, r.scope, r.company_id AS "companyId",
    r.valuation_method AS "valuationMethod", r.progress_total AS "progressTotal",
    r.progress_done AS "progressDone", r.error, r.started_by AS "startedBy",
    COALESCE(u.name, u.email) AS "startedByName", r.system_date AS "systemDate",
    r.posting_date AS "postingDate", r.started_at AS "startedAt", r.finished_at AS "finishedAt"
  FROM valuation_runs r LEFT JOIN users u ON u.id = r.started_by`;

function viewRun(row: RunRow): ValuationRun {
  const scope: unknown = typeof row.scope === 'string' ? JSON.parse(row.scope) : row.scope;
  return { ...row, scope: (scope ?? {}) as RunScope };
}

export async function getRun(tenant: Tenant, id: string): Promise<ValuationRun | null> {
  const row = await tenant.db.first<RunRow>(
    `${runSelect} WHERE r.organisation_id = $1 AND r.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? viewRun(row) : null;
}

/** The runs of the organisation, newest first. */
export async function listRuns(tenant: Tenant, limit = 50): Promise<ValuationRun[]> {
  const rows = await tenant.db.query<RunRow>(
    `${runSelect} WHERE r.organisation_id = $1 ORDER BY r.seq DESC LIMIT $2`,
    [tenant.organisationId, limit]
  );
  return rows.map(viewRun);
}

/** The lines a run classified, optionally of one metal. */
export async function getRunLines(
  tenant: Tenant,
  runId: string,
  metal?: string
): Promise<RunLine[]> {
  const params: unknown[] = [tenant.organisationId, runId];
  let metalFilter = '';
  if (metal !== undefined) {
    params.push(metal);
    metalFilter = ` AND metal = $${params.length}`;
  }
  return tenant.db.query<RunLine>(
    `SELECT id, hedging_line_id AS "hedgingLineId", pricing_line_id AS "pricingLineId",
            contract_id AS "contractId", contract_number AS "contractNumber", item_id AS "itemId",
            lot_id AS "lotId", lot_number AS "lotNumber", side, line_kind AS "lineKind", metal,
            reference_id AS "referenceId", quote_day AS "quoteDay", delivery_date AS "deliveryDate",
            quantity_kg::text AS "quantityKg", delivered, fixed, price::text AS price,
            closing_price::text AS "closingPrice", is_reversal AS "isReversal",
            stored_status AS "storedStatus"
       FROM valuation_run_lines
      WHERE organisation_id = $1 AND run_id = $2${metalFilter}
      ORDER BY contract_number, lot_number NULLS FIRST, pricing_line_id, quote_day, seq`,
    params
  );
}

export interface RunMetal {
  metal: string;
  referenceId: string | null;
  closingRate: string;
  closingDate: string;
}

export async function getRunMetals(tenant: Tenant, runId: string): Promise<RunMetal[]> {
  return tenant.db.query<RunMetal>(
    `SELECT metal, reference_id AS "referenceId", closing_rate::text AS "closingRate",
            closing_date AS "closingDate"
       FROM valuation_run_metals WHERE organisation_id = $1 AND run_id = $2 ORDER BY metal`,
    [tenant.organisationId, runId]
  );
}

// --- start ------------------------------------------------------------------------------------

/** The company whose valuation method the run uses, and that method. */
async function resolveMethod(
  tenant: Tenant,
  scope: RunScope
): Promise<{ companyId: string | null; method: string }> {
  if (scope.companyId) {
    const company = await getCompany(tenant, scope.companyId);
    if (!company)
      throw new RunInputError('scope.companyId', 'Choose a company of this organisation');
    return { companyId: company.id, method: company.stockValuationMethod ?? 'WAVG' };
  }
  const companies = await listCompanies(tenant);
  if (companies.length > 1) {
    throw new RunInputError(
      'scope.companyId',
      'Choose the company whose valuation method the run uses'
    );
  }
  const only = companies[0];
  return { companyId: only?.id ?? null, method: only?.stockValuationMethod ?? 'WAVG' };
}

/**
 * Saves a run as a simulation (status queued) and returns it; nothing is calculated yet. The run date can
 * be today, in the past or in the future. Throws a ZodError on bad input and RunInputError when the
 * company, contract or valuation method does not allow a run.
 */
export async function startRun(
  tenant: Tenant,
  rawInput: StartRunInput,
  options: { today?: string } = {}
): Promise<ValuationRun> {
  const input = startRunInput.parse(rawInput);
  const { companyId, method } = await resolveMethod(tenant, input.scope);
  if (!isSupportedMethod(method)) {
    throw new RunInputError(
      'scope.companyId',
      `The Metal Report values the ending inventory with ${SUPPORTED_METHODS.join(', ')} only; the company uses ${method}`
    );
  }
  if (input.scope.contractId) {
    const contract = await tenant.db.first<{ id: string }>(
      'SELECT id FROM contracts WHERE organisation_id = $1 AND id = $2',
      [tenant.organisationId, input.scope.contractId]
    );
    if (!contract)
      throw new RunInputError('scope.contractId', 'Choose a contract of this organisation');
  }
  const id = newId('vr');
  await tenant.db.batch([
    sql(
      `INSERT INTO valuation_runs (id, organisation_id, number, run_date, scope, company_id,
                                   valuation_method, started_by, posting_date)
       SELECT $1, $2, 'VR' || lpad((COALESCE(MAX(substr(number, 3)::int), 0) + 1)::text, 6, '0'),
              $3, $4::jsonb, $5, $6, $7, $8
         FROM valuation_runs WHERE organisation_id = $2`,
      id,
      tenant.organisationId,
      input.runDate,
      JSON.stringify(input.scope),
      companyId,
      method,
      tenant.userId,
      options.today ?? todayDate()
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'valuation_run.started',
      objectType: 'valuation_run',
      objectId: id,
      details: { runDate: input.runDate, scope: input.scope, method },
    }),
  ]);
  const run = await getRun(tenant, id);
  if (!run) throw new RunNotFoundError(id);
  return run;
}

// --- process ----------------------------------------------------------------------------------

export interface ProcessOptions {
  /** Hedging lines written per step (default 100). */
  chunkSize?: number;
  /** The clock, for the heartbeat. */
  now?: () => Date;
  /** Called after every step with the progress written so far (tests watch the progress here). */
  onProgress?: (progress: { done: number; total: number }) => Promise<void> | void;
}

interface SourceRow extends SourceLine {
  /** Posting date of the line (for the audit of what was used). */
  postingDate: string;
}

/** The hedging lines posted on or before the run date, within the scope. Tenant-scoped. */
async function sourceLines(tenant: Tenant, run: ValuationRun): Promise<SourceRow[]> {
  const params: unknown[] = [tenant.organisationId, run.runDate];
  const where = [
    'h.organisation_id = $1',
    'h.posting_date <= $2',
    'pl.posting_date <= $2',
    'c.posting_date <= $2',
    '(lot.id IS NULL OR (lot.posting_date <= $2 AND d.posting_date <= $2))',
    // a lot the buyer rejected by the run date leaves the run (story 6b1e8e1a)
    `NOT EXISTS (SELECT 1 FROM lot_rejection_decisions rj
                  WHERE rj.organisation_id = h.organisation_id AND rj.lot_id = h.lot_id
                    AND rj.decision = 'reject' AND rj.posting_date <= $2)`,
  ];
  const add = (condition: (n: string) => string, value: unknown) => {
    params.push(value);
    where.push(condition(`$${params.length}`));
  };
  const { scope } = run;
  if (scope.contractId) add((n) => `pl.contract_id = ${n}`, scope.contractId);
  if (scope.periodFrom) add((n) => `h.quote_day >= ${n}`, scope.periodFrom);
  if (scope.periodTo) add((n) => `h.quote_day <= ${n}`, scope.periodTo);
  if (scope.metals?.length) {
    const marks = scope.metals.map((m) => {
      params.push(m.toLowerCase());
      return `$${params.length}`;
    });
    where.push(`lower(pl.metal) IN (${marks.join(', ')})`);
  }
  return tenant.db.query<SourceRow>(
    `SELECT h.id AS "hedgingLineId", h.pricing_line_id AS "pricingLineId", pl.contract_id AS "contractId",
            c.number AS "contractNumber", pl.item_id AS "itemId", h.lot_id AS "lotId", lot.number AS "lotNumber",
            CASE c.direction WHEN 'purchase' THEN 'buy' ELSE 'sell' END AS side,
            pl.line_kind AS "lineKind", pl.metal, pl.metal_reference_id AS "referenceId",
            h.quote_day AS "quoteDay", COALESCE(lot.delivery_date, c.delivery_date, c.start_date) AS "deliveryDate",
            h.quantity_kg::text AS "quantityKg", h.price::text AS "storedPrice", h.price_status AS "storedStatus",
            h.is_reversal AS "isReversal", h.posting_date AS "postingDate"
       FROM metal_hedging_lines h
       JOIN pricing_lines pl ON pl.id = h.pricing_line_id AND pl.organisation_id = h.organisation_id
       JOIN contracts c ON c.id = pl.contract_id AND c.organisation_id = h.organisation_id
       LEFT JOIN lots lot ON lot.id = h.lot_id AND lot.organisation_id = h.organisation_id
       LEFT JOIN deliveries d ON d.id = lot.delivery_id AND d.organisation_id = h.organisation_id
      WHERE ${where.join(' AND ')}
      ORDER BY c.number, lot.number NULLS FIRST, pl.id, h.quote_day, h.seq`,
    params
  );
}

/** The quotes the run may use: published (posted) on or before the run date, per reference. */
async function priceBook(
  tenant: Tenant,
  runDate: string,
  referenceIds: readonly string[]
): Promise<PriceBook> {
  const closing = new Map<string, { value: string; date: string }>();
  const published = new Map<string, Map<string, string>>();
  for (const referenceId of referenceIds) {
    const rows = await tenant.db.query<{ date: string; value: string }>(
      `SELECT price_date AS date, value::text AS value FROM prices
        WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date <= $3 AND posting_date <= $3
          AND review_status <> 'flagged'
        ORDER BY price_date DESC`,
      [tenant.organisationId, referenceId, runDate]
    );
    published.set(referenceId, new Map(rows.map((r) => [r.date, r.value])));
    const latest = rows[0];
    if (latest) closing.set(referenceId, { value: latest.value, date: latest.date });
  }
  return { runDate, closing, published };
}

const insertLine = (tenant: Tenant, runId: string, l: RunLine): Statement =>
  sql(
    `INSERT INTO valuation_run_lines
       (id, organisation_id, run_id, hedging_line_id, pricing_line_id, contract_id, contract_number, item_id,
        lot_id, lot_number, side, line_kind, metal, reference_id, quote_day, delivery_date, quantity_kg,
        delivered, fixed, price, closing_price, is_reversal, stored_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)`,
    l.id,
    tenant.organisationId,
    runId,
    l.hedgingLineId,
    l.pricingLineId,
    l.contractId,
    l.contractNumber,
    l.itemId,
    l.lotId,
    l.lotNumber,
    l.side,
    l.lineKind,
    l.metal,
    l.referenceId,
    l.quoteDay,
    l.deliveryDate,
    l.quantityKg,
    l.delivered,
    l.fixed,
    l.price,
    l.closingPrice,
    l.isReversal,
    l.storedStatus
  );

/**
 * The penalty each lot (and each delivery without lots) of the run's contracts carries on the run date:
 * the final amount once a final analysis was posted by then, else the provisional one. Four reads at most,
 * whatever the number of contracts.
 */
async function runPenalties(
  tenant: Tenant,
  runDate: string,
  lines: readonly RunLine[]
): Promise<RunPenalty[]> {
  const numbers = new Map(lines.map((l) => [l.contractId, l.contractNumber]));
  const results = await readContractPenalties(tenant, [...numbers.keys()], runDate);
  // a lot rejected by the run date carries no penalty and is not listed (its lines are left out too)
  return results.flatMap((r) =>
    r.sources
      .filter((s) => !s.rejected)
      .map((s) => ({
        contractId: r.contractId,
        contractNumber: numbers.get(r.contractId) ?? '',
        sourceKind: s.kind,
        sourceId: s.id,
        sourceNumber: s.number,
        stage: s.applied,
        amount: s.appliedAmount,
        complete: s.applied === null ? true : s[s.applied].amount !== null,
        provisionalAmount: s.provisional.amount,
        finalAmount: s.final.amount,
        currency: r.currency,
      }))
  );
}

/** The penalties a run deducted per currency, for its audit row. */
function penaltyTotals(penalties: readonly RunPenalty[]): Record<string, string> {
  const totals: Record<string, string> = {};
  for (const p of penalties) {
    totals[p.currency] = toDecimalString(
      add(amount(totals[p.currency] ?? '0'), amount(p.amount)),
      2
    );
  }
  return totals;
}

const insertPenalty = (tenant: Tenant, runId: string, p: RunPenalty): Statement =>
  sql(
    `INSERT INTO valuation_run_penalties
       (id, organisation_id, run_id, contract_id, contract_number, source_kind, source_id, source_number,
        stage, amount, complete, provisional_amount, final_amount, currency)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    newId('vrp'),
    tenant.organisationId,
    runId,
    p.contractId,
    p.contractNumber,
    p.sourceKind,
    p.sourceId,
    p.sourceNumber,
    p.stage,
    p.amount,
    p.complete,
    p.provisionalAmount,
    p.finalAmount,
    p.currency
  );

/** What a run deducted for impurity penalties, per lot or delivery. */
export async function getRunPenalties(tenant: Tenant, runId: string): Promise<RunPenalty[]> {
  return tenant.db.query<RunPenalty>(
    `SELECT contract_id AS "contractId", contract_number AS "contractNumber", source_kind AS "sourceKind",
            source_id AS "sourceId", source_number AS "sourceNumber", stage, amount::text AS amount,
            complete, provisional_amount::text AS "provisionalAmount", final_amount::text AS "finalAmount",
            currency
       FROM valuation_run_penalties
      WHERE organisation_id = $1 AND run_id = $2
      ORDER BY contract_number, source_number`,
    [tenant.organisationId, runId]
  );
}

/** Provenance of the closing rate a run values its not yet fixed lines at: where it comes from. */
function closingRateProvenance(
  tenant: Tenant,
  run: Pick<ValuationRun, 'id' | 'runDate'>,
  metal: string,
  referenceId: string,
  closing: { value: string; date: string }
): Statement {
  return provenanceStatement(tenant, {
    objectType: 'valuation_run',
    objectId: run.id,
    field: `${metal}.closingRate`,
    value: `${closing.value} USD/kg`,
    trigger: 'market',
    mode: 'automatic',
    formula: 'the last known quote of the reference published on or before the run date',
    inputs: [
      { name: 'run date', value: run.runDate },
      { name: 'quote date', value: closing.date },
      { name: 'reference', value: referenceId },
    ],
  });
}

/** Provenance of every figure of the Metal Report of a run: the formula and the inputs it was worked out from. */
export function reportProvenance(
  tenant: Tenant,
  run: Pick<ValuationRun, 'id' | 'runDate'>,
  report: MetalReport,
  lineCount: number
): Statement[] {
  return report.rows.map((row) =>
    provenanceStatement(tenant, {
      objectType: 'valuation_run',
      objectId: run.id,
      field: `${report.metal}.${row.key}`,
      value:
        row.valueUsd === null
          ? `${row.kg} kg`
          : `${row.kg} kg | ${row.valueUsd} USD | ${row.unitPrice} USD/kg`,
      trigger: 'market',
      mode: 'automatic',
      formula: row.formula.slice(0, 300),
      inputs: [
        { name: 'run date', value: run.runDate },
        { name: 'metal', value: report.metal },
        { name: 'closing rate (USD/kg)', value: report.closingRate, source: report.closingDate },
        { name: 'valuation method', value: report.method },
        { name: 'hedging lines', value: lineCount },
      ],
    })
  );
}

/**
 * Takes the run (queued, or running but stale) and works it through to done or failed. Returns the run as it
 * is afterwards; a run that someone else is processing, or has finished, is returned untouched.
 */
export async function processRun(
  tenant: Tenant,
  runId: string,
  options: ProcessOptions = {}
): Promise<ValuationRun> {
  const now = options.now ?? (() => new Date());
  const stamp = now();
  const claimed = await tenant.db.query<{ id: string }>(
    `UPDATE valuation_runs
        SET status = 'running', started_at = $3, heartbeat_at = $3, finished_at = NULL, error = NULL,
            progress_done = 0
      WHERE organisation_id = $1 AND id = $2
        AND (status = 'queued' OR (status = 'running' AND heartbeat_at < $4))
      RETURNING id`,
    [
      tenant.organisationId,
      runId,
      stamp.toISOString(),
      new Date(stamp.getTime() - STALE_AFTER_MS).toISOString(),
    ]
  );
  const existing = await getRun(tenant, runId);
  if (!existing) throw new RunNotFoundError(runId);
  if (claimed.length === 0) return existing;

  try {
    await tenant.db.batch([
      sql(
        'DELETE FROM valuation_run_lines WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
      sql(
        'DELETE FROM valuation_run_metals WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
      sql(
        'DELETE FROM valuation_run_penalties WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
    ]);
    const sources = await sourceLines(tenant, existing);
    const book = await priceBook(tenant, existing.runDate, [
      ...new Set(sources.map((s) => s.referenceId)),
    ]);
    const includeKnown = existing.scope.includeKnown ?? false;
    const lines: RunLine[] = sources.map((s) => ({
      id: newId('vrl'),
      ...classifyLine(s, book, includeKnown),
    }));
    await tenant.db.execute(
      'UPDATE valuation_runs SET progress_total = $3 WHERE organisation_id = $1 AND id = $2',
      [tenant.organisationId, runId, lines.length]
    );
    await options.onProgress?.({ done: 0, total: lines.length });
    const chunkSize = Math.max(
      1,
      options.chunkSize ?? Math.max(DEFAULT_CHUNK, Math.ceil(lines.length / MAX_CHUNKS))
    );
    for (let i = 0; i < lines.length; i += chunkSize) {
      const chunk = lines.slice(i, i + chunkSize);
      const done = i + chunk.length;
      await tenant.db.batch([
        ...chunk.map((l) => insertLine(tenant, runId, l)),
        sql(
          `UPDATE valuation_runs SET progress_done = $3, heartbeat_at = $4
            WHERE organisation_id = $1 AND id = $2 AND status = 'running'`,
          tenant.organisationId,
          runId,
          done,
          now().toISOString()
        ),
      ]);
      await options.onProgress?.({ done, total: lines.length });
    }

    // Impurity penalties as of the run date (story 6b1e8e41): kept with the run like its lines.
    const penalties = await runPenalties(tenant, existing.runDate, lines);

    const method = existing.valuationMethod;
    if (!isSupportedMethod(method)) {
      throw new Error(`The Metal Report does not support the valuation method ${method} yet`);
    }
    const metals = [...new Set(lines.map((l) => l.metal))].sort();
    const statements: Statement[] = [];
    for (const metal of metals) {
      const ofMetal = lines.filter((l) => l.metal === metal);
      const referenceId = [...new Set(ofMetal.map((l) => l.referenceId))].sort()[0] ?? '';
      const closing = book.closing.get(referenceId);
      if (!closing) throw new MissingClosingPriceError(referenceId, existing.runDate);
      statements.push(
        sql(
          `INSERT INTO valuation_run_metals (id, organisation_id, run_id, metal, reference_id, closing_rate, closing_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          newId('vrm'),
          tenant.organisationId,
          runId,
          metal,
          referenceId,
          closing.value,
          closing.date
        )
      );
      statements.push(closingRateProvenance(tenant, existing, metal, referenceId, closing));
      const report = buildMetalReport({
        metal,
        closingRate: closing.value,
        closingDate: closing.date,
        method,
        lines: ofMetal,
        inputs: await strategicReportInputs(tenant, existing, metal),
      });
      statements.push(...reportProvenance(tenant, existing, report, ofMetal.length));
    }
    statements.push(...penalties.map((p) => insertPenalty(tenant, runId, p)));
    statements.push(
      sql(
        `UPDATE valuation_runs SET status = 'done', finished_at = $3, progress_done = $4
          WHERE organisation_id = $1 AND id = $2`,
        tenant.organisationId,
        runId,
        now().toISOString(),
        lines.length
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'valuation_run.completed',
        objectType: 'valuation_run',
        objectId: runId,
        details: {
          runDate: existing.runDate,
          lines: lines.length,
          metals,
          ...(penalties.length > 0 ? { penalties: penaltyTotals(penalties) } : {}),
        },
      })
    );
    await tenant.db.batch(statements);
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'The run failed';
    // The run page shows this: a known technical failure (a Worker limit, the database) in plain words.
    const message = explainCause(raw);
    if (!(error instanceof MissingClosingPriceError)) {
      createLogger('error').error('Valuation run failed', { runId, message: raw });
    }
    await tenant.db.batch([
      sql(
        'DELETE FROM valuation_run_lines WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
      sql(
        'DELETE FROM valuation_run_metals WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
      sql(
        'DELETE FROM valuation_run_penalties WHERE organisation_id = $1 AND run_id = $2',
        tenant.organisationId,
        runId
      ),
      sql(
        `UPDATE valuation_runs SET status = 'failed', error = $3, finished_at = $4
          WHERE organisation_id = $1 AND id = $2`,
        tenant.organisationId,
        runId,
        message.slice(0, 500),
        now().toISOString()
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'valuation_run.failed',
        objectType: 'valuation_run',
        objectId: runId,
        details: { message: message.slice(0, 500) },
      }),
    ]);
  }
  const run = await getRun(tenant, runId);
  if (!run) throw new RunNotFoundError(runId);
  return run;
}
