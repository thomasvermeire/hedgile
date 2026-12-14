import { z } from 'zod';
import { directionSchema } from '../../contracts/contracts.js';
import { listCallOffs, listDeliveries, listLots } from '../../deliveries/deliveries.server.js';
import { listInvoices } from '../../invoices/invoices.server.js';
import { listAnalyses } from '../../quality/analysis.server.js';
import { urls } from '../urls.js';
import { paginate, pageFields } from './paging.js';
import { organisationTool } from './types.js';

export const listProcessObjects = organisationTool({
  name: 'list_process_objects',
  title: 'Call-offs, deliveries, lots, analyses and invoices',
  description:
    'Call-offs, deliveries (with their declared figures and shipment references: references.blNumber, blDate, vessel, shipmentNumber, placeOfLoading; null when not known), lots (weights in kg, metal content), analyses (per lot and quality stage) or invoices (provisional and final, with totals) across contracts, or of one contract. Each record carries its url. For one contract in full use get_contract.',
  readOnly: true,
  input: z.object({
    kind: z.enum(['call_offs', 'deliveries', 'lots', 'analyses', 'invoices']),
    contractId: z.string().trim().min(1).optional(),
    side: directionSchema.optional().describe('purchase or sales (not for analyses).'),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    const filter = {
      ...(input.contractId ? { contractId: input.contractId } : {}),
      ...(input.side ? { direction: input.side } : {}),
    };
    switch (input.kind) {
      case 'call_offs': {
        const page = paginate(await listCallOffs(ctx.tenant, filter), input);
        return {
          ...page,
          items: page.items.map((x) => ({ ...x, url: link.callOffs(x.direction) })),
        };
      }
      case 'deliveries': {
        const page = paginate(await listDeliveries(ctx.tenant, filter), input);
        return {
          ...page,
          items: page.items.map((x) => ({ ...x, url: link.deliveries(x.direction) })),
        };
      }
      case 'lots': {
        const page = paginate(await listLots(ctx.tenant, filter), input);
        return {
          ...page,
          items: page.items.map((x) => ({ ...x, url: link.lot(x.direction, x.id) })),
        };
      }
      case 'invoices': {
        const page = paginate(await listInvoices(ctx.tenant, filter), input);
        return {
          ...page,
          items: page.items.map((x) => ({ ...x, url: link.contract(x.direction, x.contractId) })),
        };
      }
      case 'analyses': {
        const page = paginate(
          await listAnalyses(ctx.tenant, input.contractId ? { contractId: input.contractId } : {}),
          input
        );
        return { ...page, items: page.items.map((x) => ({ ...x, url: link.analyses() })) };
      }
    }
  },
});
