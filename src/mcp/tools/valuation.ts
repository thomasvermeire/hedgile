import { z } from 'zod';
import { getMetalReports } from '../../valuation/report.server.js';
import { getRun, listRuns } from '../../valuation/runs.server.js';
import { describeScope } from '../../valuation/runs.js';
import { urls } from '../urls.js';
import { paginate, pageFields } from './paging.js';
import { organisationTool, ToolError } from './types.js';

export const listValuationRuns = organisationTool({
  name: 'list_valuation_runs',
  title: 'Valuation runs',
  description:
    'The saved valuation runs (simulations), newest first: number, run date, status (queued, running, done, failed), scope, valuation method and who started it. Each run carries the url of its Metal Report.',
  readOnly: true,
  input: z.object({
    status: z.enum(['queued', 'running', 'done', 'failed']).optional(),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    const runs = (await listRuns(ctx.tenant, 500)).filter(
      (r) => !input.status || r.status === input.status
    );
    const page = paginate(runs, input);
    return {
      ...page,
      items: page.items.map((r) => ({
        ...r,
        scopeText: describeScope(r.scope),
        url: link.metalReport(r.id),
      })),
    };
  },
});

export const getMetalReportTool = organisationTool({
  name: 'get_metal_report',
  title: 'Metal Report of a valuation run',
  description:
    'The Metal Report (exposure per metal: starting and ending inventory, purchases, sales, commitments, open, short and long positions) of a valuation run, by default the latest finished one. Each row has kg of metal, value in USD and unit price in USD/kg as decimal strings, null where a row has no such figure, and the formula behind it. A run is the situation on its run date and never changes afterwards.',
  readOnly: true,
  input: z.object({
    runId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('A run id from list_valuation_runs; default the latest done run.'),
    metal: z.string().trim().min(1).optional().describe('Only this metal, e.g. Nickel.'),
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    let runId = input.runId;
    if (!runId) {
      runId = (await listRuns(ctx.tenant, 500)).find((r) => r.status === 'done')?.id;
      if (!runId) {
        return { run: null, reports: [], message: 'No valuation run has finished yet.' };
      }
    } else if (!(await getRun(ctx.tenant, runId))) {
      throw new ToolError(`There is no valuation run ${runId} in this organisation`);
    }
    const result = await getMetalReports(ctx.tenant, runId);
    if (!result) throw new ToolError(`There is no valuation run ${runId} in this organisation`);
    const wanted = input.metal?.toLowerCase();
    return {
      run: {
        ...result.run,
        scopeText: describeScope(result.run.scope),
        url: link.metalReport(runId),
      },
      reports: result.reports
        .filter((r) => !wanted || r.metal.toLowerCase() === wanted)
        .map((r) => ({
          metal: r.metal,
          method: r.method,
          closingRate: r.closingRate,
          closingDate: r.closingDate,
          url: link.metalReport(runId),
          rows: r.rows.map((row) => ({
            key: row.key,
            label: row.label,
            section: row.section,
            kg: row.kg,
            valueUsd: row.valueUsd,
            unitPrice: row.unitPrice,
            formula: row.formula,
          })),
        })),
    };
  },
});
