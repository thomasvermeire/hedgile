import { z } from 'zod';
import { contractTypes, directionSchema, type ContractSummary } from '../../contracts/contracts.js';
import { listContractItems, listContracts } from '../../contracts/contracts.server.js';
import { getContractOverview } from '../../contracts/overview.server.js';
import { listMaterials } from '../../master-data/materials.server.js';
import { listPartners } from '../../partners/partners.server.js';
import type { Tenant } from '../../tenancy/tenant.js';
import { urls } from '../urls.js';
import { paginate, pageFields } from './paging.js';
import { organisationTool, ToolError } from './types.js';

const contains = (text: string | null | undefined, needle: string) =>
  (text ?? '').toLowerCase().includes(needle.toLowerCase());

/** Every number a contract is known by: ours (PC000001), our reference, their number, their reference. */
const referencesOf = (c: ContractSummary): (string | null)[] => [
  c.number,
  c.ourReference,
  c.externalNumber,
  c.counterpartyReference,
];

/** The contract summary with its address and the materials of its items. */
function describeContract(
  baseUrl: string,
  c: ContractSummary,
  materials: {
    code: string;
    name: string;
    originCountry?: string | null;
    originText?: string | null;
  }[]
) {
  return { ...c, materials, url: urls(baseUrl).contract(c.direction, c.id) };
}

async function materialsOf(tenant: Tenant, contractId: string) {
  return (await listContractItems(tenant, contractId)).map((i) => ({
    id: i.materialId,
    code: i.materialCode,
    name: i.materialName,
    originCountry: i.originCountry,
    originText: i.originText,
  }));
}

export const listContractsTool = organisationTool({
  name: 'list_contracts',
  title: 'Contracts',
  description:
    'Purchase and sales contracts, with filters. "Open" means the contract is open (not closed). side: purchase or sales. number matches part of the Hedgile number (PC000001), our reference (P118317), their contract number (54917731) and their reference, ignoring case. partner matches a vendor or customer by name or number, material by code or name. Each contract carries its contractType (spot, term or null when not stated), its url, its incoterm (rule, incotermPlace, incotermVersion; null when not set) and, per material, the country of origin (originCountry code, originText as printed).',
  readOnly: true,
  input: z.object({
    side: directionSchema.optional().describe('purchase or sales'),
    open: z.boolean().optional().describe('true: only open contracts; false: only closed ones.'),
    contractType: z
      .enum(contractTypes)
      .optional()
      .describe(
        'spot (one delivery, Hedgile makes its call-off) or term (called off over time). Contracts with no type stated never match.'
      ),
    number: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'Part of the Hedgile number, our reference, their contract number or their reference (any case).'
      ),
    partner: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Part of the vendor or customer name or number.'),
    material: z.string().trim().min(1).optional().describe('Part of a material code or name.'),
    ...pageFields,
  }),
  run: async (ctx, input) => {
    const { tenant, baseUrl } = ctx;
    let contracts: ContractSummary[] = await listContracts(
      tenant,
      input.side ? { direction: input.side } : {}
    );
    if (input.open !== undefined) {
      contracts = contracts.filter((c) => (c.status === 'open') === input.open);
    }
    if (input.contractType) {
      contracts = contracts.filter((c) => c.contractType === input.contractType);
    }
    const number = input.number;
    if (number) {
      contracts = contracts.filter((c) => referencesOf(c).some((r) => contains(r, number)));
    }
    const partner = input.partner;
    if (partner) {
      contracts = contracts.filter(
        (c) => contains(c.partnerName, partner) || contains(c.partnerNumber, partner)
      );
    }
    const material = input.material;
    const known = new Map<string, { id: string; code: string; name: string }[]>();
    if (material) {
      const kept: ContractSummary[] = [];
      for (const c of contracts) {
        const found = await materialsOf(tenant, c.id);
        known.set(c.id, found);
        if (found.some((m) => contains(m.code, material) || contains(m.name, material)))
          kept.push(c);
      }
      contracts = kept;
    }
    const page = paginate(contracts, input);
    const items = await Promise.all(
      page.items.map(async (c) =>
        describeContract(baseUrl, c, known.get(c.id) ?? (await materialsOf(tenant, c.id)))
      )
    );
    return { ...page, items };
  },
});

export const getContractTool = organisationTool({
  name: 'get_contract',
  title: 'One contract in full',
  description:
    'One contract with its delivery terms (contract.incoterm rule, incotermPlace, incotermVersion), its items (country of origin as originCountry ISO code and originText as printed, quality, pricing conditions), charges, other pricing conditions (lump sums for the whole contract: description, direction deduct|add, amount, currency), the impurity penalty schedule in `contract.penalties` (one row per element or element sum such as Pb+Zn: unit pct|ppm|g_per_dmt, freeLimit, step, ratePerStep, currency, rateBasis dmt|wmt, rejectionLimit, proRata, cap; an empty list when the contract has no penalty clause), call-offs, deliveries (each with its shipment references: B/L number and date, vessel, shipment number, place of loading; null when not known), lots, inspection lots, analyses, certificates, the active quality of each lot (final FA, else PA, else TA; null when no analysis is known), invoices and pricing lines, and `penalties`: the impurity penalties worked out per lot (and per delivery without lots, from its declared assays and DMT), provisional (PA analysis) and final (FA analysis) side by side, each with its rows (assay in the row unit, steps, perUnit per dmt or wmt, amount; null = not calculable, e.g. a missing assay, never 0), perDmt / perWmt / amount totals and `applied` (the stage the value deducts: final once it exists, else provisional); null when the contract has no penalty schedule. Pass the contract id, its number (PC000001), our reference (P118317), their contract number (54917731) or their reference.',
  readOnly: true,
  input: z.object({
    contract: z.string().trim().min(1).describe('Contract id or number.'),
  }),
  run: async (ctx, input) => {
    const { tenant, baseUrl } = ctx;
    const link = urls(baseUrl);
    let id = input.contract;
    if (!(await getContractOverview(tenant, id))) {
      const wanted = input.contract.toLowerCase();
      const found = (await listContracts(tenant)).filter((c) =>
        referencesOf(c).some((r) => r?.toLowerCase() === wanted)
      );
      if (found.length > 1) {
        throw new ToolError(
          `More than one contract matches ${input.contract}: ${found.map((c) => `${c.number} (${c.id})`).join(', ')}. Pass the id.`
        );
      }
      const only = found[0];
      if (!only) throw new ToolError(`There is no contract ${input.contract} in this organisation`);
      id = only.id;
    }
    const o = await getContractOverview(tenant, id);
    if (!o) throw new ToolError(`There is no contract ${input.contract} in this organisation`);
    const side = o.contract.direction;
    const url = link.contract(side, id);
    return {
      contract: { ...o.contract, url },
      totals: o.totals,
      callOffs: o.callOffs.map((x) => ({ ...x, url: link.callOffs(side) })),
      deliveries: o.deliveries.map((x) => ({ ...x, url: link.deliveries(side) })),
      deliveryTotals: o.deliveryTotals,
      lots: o.lots.map((x) => ({ ...x, url: link.lot(side, x.id) })),
      inspectionLots: o.inspectionLots,
      analyses: o.analyses.map((x) => ({ ...x, url: link.analyses() })),
      certificates: o.certificates,
      activeQuality: o.activeQuality,
      invoices: o.invoices.map((x) => ({ ...x, url })),
      pricingLines: o.pricingLines,
      penalties: o.penalties ?? null,
    };
  },
});

export const searchTool = organisationTool({
  name: 'search',
  title: 'Search by number, partner or material',
  description:
    'Find contracts (by Hedgile number, counterparty number or reference such as P118317), vendors and customers (by name or number) and materials (by code or name) with one text. Each hit carries its url; at most 10 per kind.',
  readOnly: true,
  input: z.object({ query: z.string().trim().min(2).describe('What to look for.') }),
  run: async (ctx, input) => {
    const q = input.query;
    const link = urls(ctx.baseUrl);
    const [contracts, partners, materials] = await Promise.all([
      listContracts(ctx.tenant),
      listPartners(ctx.tenant),
      listMaterials(ctx.tenant),
    ]);
    return {
      contracts: contracts
        .filter(
          (c) =>
            contains(c.number, q) ||
            contains(c.externalNumber, q) ||
            contains(c.counterpartyReference, q) ||
            contains(c.partnerName, q)
        )
        .slice(0, 10)
        .map((c) => ({
          id: c.id,
          number: c.number,
          externalNumber: c.externalNumber,
          side: c.direction,
          status: c.status,
          partner: c.partnerName,
          url: link.contract(c.direction, c.id),
        })),
      partners: partners
        .filter((p) => contains(p.name, q) || contains(p.number, q))
        .slice(0, 10)
        .map((p) => ({
          id: p.id,
          number: p.number,
          role: p.role,
          name: p.name,
          url: link.partner(p.role, p.id),
        })),
      materials: materials
        .filter((m) => contains(m.code, q) || contains(m.name, q))
        .slice(0, 10)
        .map((m) => ({
          id: m.id,
          code: m.code,
          name: m.name,
          metal: m.metal,
          url: link.material(m.id),
        })),
    };
  },
});
