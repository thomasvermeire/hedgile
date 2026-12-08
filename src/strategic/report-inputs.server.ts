import type { Tenant } from '../tenancy/tenant.js';
import type { ReportInputs } from '../valuation/report.js';
import { strategicBuildUp } from './build.server.js';

/**
 * What the Metal Report takes from the booked strategic inventory build-ups: the build-up row of a metal for the
 * run's company, counting the build-ups posted on or before the run date. Without a build-up there is no input,
 * so the report is exactly the one without strategic inventory.
 */
export async function strategicReportInputs(
  tenant: Tenant,
  run: { companyId: string | null; runDate: string },
  metal: string
): Promise<ReportInputs> {
  const buildUp = await strategicBuildUp(tenant, {
    companyId: run.companyId,
    metal,
    asOf: run.runDate,
  });
  return buildUp ? { strategicBuildUp: buildUp } : {};
}
