/**
 * The Metal Report of a finished valuation run, and the drill-down from its figures to the lines behind
 * them. The report is worked out from the lines the run saved (see report.ts), so it never changes after the
 * run, whatever happens to the contracts later. Business rules only: no Hono, no React.
 */
import type { Tenant } from '../tenancy/tenant.js';
import type { RunLine } from './lines.js';
import {
  buildMetalReport,
  drillLines,
  sumDrill,
  type MetalReport,
  type ReportInputs,
  type ReportRow,
} from './report.js';
import { strategicReportInputs } from '../strategic/report-inputs.server.js';
import { getRun, getRunLines, getRunMetals, getRunPenalties } from './runs.server.js';
import { contractValues, type ContractValue } from './penalties.js';
import { hedgingUrl } from '../hedging/views.js';
import type { DrillDown, DrillEntry, DrillGroup } from './drill.js';
import { contractUrl, lotUrl, pricingLineUrl, type ValuationRun } from './runs.js';

export class RunNotReadyError extends Error {
  constructor(run: Pick<ValuationRun, 'number' | 'status'>) {
    super(`Valuation run ${run.number} is ${run.status}: its Metal Report is not available`);
    this.name = 'RunNotReadyError';
  }
}

export class ReportRowNotFoundError extends Error {
  constructor(metal: string, row: string) {
    super(`The Metal Report of ${metal} has no row ${row}`);
    this.name = 'ReportRowNotFoundError';
  }
}

export interface MetalReports {
  run: ValuationRun;
  reports: MetalReport[];
  /** Contracts with a penalty schedule, valued net of the penalties the run applied (empty when none). */
  contractValues: ContractValue[];
}

async function requireDoneRun(tenant: Tenant, runId: string): Promise<ValuationRun | null> {
  const run = await getRun(tenant, runId);
  if (!run) return null;
  if (run.status !== 'done') throw new RunNotReadyError(run);
  return run;
}

function reportOf(
  metal: { metal: string; closingRate: string; closingDate: string },
  lines: readonly RunLine[],
  inputs: ReportInputs = {}
): MetalReport {
  return buildMetalReport({
    metal: metal.metal,
    closingRate: metal.closingRate,
    closingDate: metal.closingDate,
    method: 'WAVG',
    lines: lines.filter((l) => l.metal === metal.metal),
    inputs,
  });
}

/** The Metal Report of every metal of a done run (null when the run is not this organisation's). */
export async function getMetalReports(tenant: Tenant, runId: string): Promise<MetalReports | null> {
  const run = await requireDoneRun(tenant, runId);
  if (!run) return null;
  const [metals, lines, penalties] = await Promise.all([
    getRunMetals(tenant, runId),
    getRunLines(tenant, runId),
    getRunPenalties(tenant, runId),
  ]);
  const reports = await Promise.all(
    metals.map(async (m) => reportOf(m, lines, await strategicReportInputs(tenant, run, m.metal)))
  );
  return { run, reports, contractValues: contractValues(lines, penalties) };
}

/** The contracts, lots and hedging lines behind one row of the Metal Report. */
export async function drillDown(
  tenant: Tenant,
  runId: string,
  metalName: string,
  rowKey: string
): Promise<DrillDown | null> {
  const run = await requireDoneRun(tenant, runId);
  if (!run) return null;
  const metal = (await getRunMetals(tenant, runId)).find(
    (m) => m.metal.toLowerCase() === metalName.toLowerCase()
  );
  if (!metal) return null;
  const lines = (await getRunLines(tenant, runId)).filter((l) => l.metal === metal.metal);
  const report = reportOf(metal, lines, await strategicReportInputs(tenant, run, metal.metal));
  const row = report.rows.find((r) => r.key === rowKey);
  if (!row) throw new ReportRowNotFoundError(metal.metal, rowKey);
  const spec = row.drill ?? { parts: [], basis: 'derived' as const };
  const entries: DrillEntry[] = drillLines(lines, spec, row.unitPriceExact ?? undefined).map(
    (e) => ({
      ...e,
      contractUrl: contractUrl(e.line.side, e.line.contractId),
      lotUrl: e.line.lotId ? lotUrl(e.line.side, e.line.lotId) : null,
      pricingLineUrl: pricingLineUrl(e.line.pricingLineId),
    })
  );
  const byContract = new Map<string, DrillEntry[]>();
  for (const e of entries)
    byContract.set(e.line.contractId, [...(byContract.get(e.line.contractId) ?? []), e]);
  const groups: DrillGroup[] = [...byContract.values()].map((list) => {
    const first = list[0] as DrillEntry;
    const total = sumDrill(list);
    return {
      contractId: first.line.contractId,
      contractNumber: first.line.contractNumber,
      side: first.line.side,
      contractUrl: first.contractUrl,
      hedgingUrl: hedgingUrl({ contractId: first.line.contractId, metal: first.line.metal }),
      ...total,
      entries: list,
    };
  });
  const sum = sumDrill(entries);
  const addsUp =
    spec.basis !== 'derived' &&
    sum.kg === row.kg &&
    (row.valueUsd === null || sum.valueUsd === row.valueUsd);
  return {
    run: { id: run.id, number: run.number, runDate: run.runDate },
    metal: metal.metal,
    row,
    basis: spec.basis,
    derivedFrom: (spec.derivedFrom ?? [])
      .map((key) => report.rows.find((r) => r.key === key))
      .filter((r): r is ReportRow => r !== undefined),
    groups,
    sum,
    addsUp,
  };
}
