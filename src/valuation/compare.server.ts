/** Compares two done valuation runs of the organisation. Business rules only: no Hono, no React. */
import type { Tenant } from '../tenancy/tenant.js';
import { compareRuns, type RunComparison } from './compare.js';
import { getMetalReports } from './report.server.js';
import { getRunLines } from './runs.server.js';

/**
 * The first run against the second (differences are second minus first). Null when either run is not this
 * organisation's; throws RunNotReadyError when one is not done yet.
 */
export async function compareValuationRuns(
  tenant: Tenant,
  fromId: string,
  toId: string
): Promise<RunComparison | null> {
  const [a, b] = await Promise.all([
    getMetalReports(tenant, fromId),
    getMetalReports(tenant, toId),
  ]);
  if (!a || !b) return null;
  const [fromLines, toLines] = await Promise.all([
    getRunLines(tenant, fromId),
    getRunLines(tenant, toId),
  ]);
  return {
    from: a.run,
    to: b.run,
    ...compareRuns({ fromLines, toLines, fromReports: a.reports, toReports: b.reports }),
  };
}
