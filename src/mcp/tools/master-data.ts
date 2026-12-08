import { z } from 'zod';
import { listCompanies } from '../../master-data/companies.server.js';
import { listMaterials, listTypicalAnalyses } from '../../master-data/materials.server.js';
import { listPartners } from '../../partners/partners.server.js';
import { partnerRoleSchema } from '../../partners/partners.js';
import { paginate, pageFields } from './paging.js';
import { organisationTool } from './types.js';
import { urls } from '../urls.js';

const matches = (search: string | undefined, ...fields: (string | null | undefined)[]) => {
  const needle = search?.trim().toLowerCase();
  return !needle || fields.some((f) => f?.toLowerCase().includes(needle));
};

export const listCompaniesTool = organisationTool({
  name: 'list_companies',
  title: 'Companies',
  description:
    'The legal entities of the organisation (master data) with their reporting currency and stock valuation method.',
  readOnly: true,
  input: z.object({
    search: z.string().optional().describe('Part of the name.'),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    const all = (await listCompanies(ctx.tenant)).filter((c) =>
      matches(input.search, c.name, c.legalName, c.commercialName)
    );
    const page = paginate(all, input);
    return { ...page, items: page.items.map((c) => ({ ...c, url: link.company(c.id) })) };
  },
});

export const listMaterialsTool = organisationTool({
  name: 'list_materials',
  title: 'Materials',
  description:
    'The materials of the organisation (code, name, metal) with their typical analysis (percentage per element, on wet NWW or dry NDW basis).',
  readOnly: true,
  input: z.object({
    search: z.string().optional().describe('Part of the code, name or metal.'),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    const [materials, analyses] = await Promise.all([
      listMaterials(ctx.tenant),
      listTypicalAnalyses(ctx.tenant),
    ]);
    const all = materials.filter((m) => matches(input.search, m.code, m.name, m.metal));
    const page = paginate(all, input);
    return {
      ...page,
      items: page.items.map((m) => ({
        ...m,
        typicalAnalysis: analyses[m.id] ?? [],
        url: link.material(m.id),
      })),
    };
  },
});

export const listPartnersTool = organisationTool({
  name: 'list_partners',
  title: 'Vendors and customers',
  description:
    'Business partners: vendors (V000001) and customers (C000001), with address and contact. Narrow by role or search a name or number.',
  readOnly: true,
  input: z.object({
    role: partnerRoleSchema.optional().describe('vendor or customer; both when left out.'),
    search: z.string().optional().describe('Part of the name or the number.'),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const link = urls(ctx.baseUrl);
    const all = (await listPartners(ctx.tenant, input.role ? { role: input.role } : {})).filter(
      (p) => matches(input.search, p.name, p.number)
    );
    const page = paginate(all, input);
    return { ...page, items: page.items.map((p) => ({ ...p, url: link.partner(p.role, p.id) })) };
  },
});
