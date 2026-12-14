/**
 * Claude's write tools. Each calls the same service function as the screen it mirrors, with the
 * caller's own tenant (their user, organisation and role), so Zod validation, admin-only rules,
 * posting dates, provenance and audit are exactly those of the browser. The write is recorded under
 * the person's name; the audit row carries `via: 'claude'` and the provenance an "Entered via" input.
 * There is deliberately no delete, archive, disable, role or export tool.
 */
import { z } from 'zod';
import { postingDateOf } from '../../deliveries/api-support.js';
import {
  createCallOff,
  createDelivery,
  createLot,
  getCallOff,
} from '../../deliveries/deliveries.server.js';
import { createContract } from '../../contracts/contracts.server.js';
import { companyInput } from '../../master-data/companies.js';
import { createCompany, updateCompany } from '../../master-data/companies.server.js';
import {
  createMaterial,
  materialInput,
  updateMaterial,
} from '../../master-data/materials.server.js';
import { partnerRoleSchema } from '../../partners/partners.js';
import {
  createPartner,
  getPartner,
  partnerInput,
  updatePartner,
} from '../../partners/partners.server.js';
import { parameterKeys, unitRuleKeys, type ParameterKey } from '../../parameters/registry.js';
import { setParameter } from '../../parameters/parameters.server.js';
import { createAnalysis } from '../../quality/analysis.server.js';
import { addManualPrice } from '../../prices/prices.server.js';
import { getRun, processRun, startRun } from '../../valuation/runs.server.js';
import { startRunInput } from '../../valuation/runs.js';
import { createDocumentDraftTool } from './documents.js';
import { addReadingRuleTool, updateReadingRuleTool } from './reading-rules.js';
import { urls } from '../urls.js';
import { organisationTool, ToolError } from './types.js';

const id = z.string().trim().min(1);

function must<T>(found: T | null | false, what: string): asserts found is T {
  if (!found) throw new ToolError(`There is no ${what} in this organisation`);
}

// --- master data ------------------------------------------------------------------------------

export const createPartnerTool = organisationTool({
  name: 'create_partner',
  title: 'Create a vendor or customer',
  description:
    'Create a vendor or customer (business partner). Its number (V000001 / C000001) is generated. Same rules as the Vendors and Customers pages.',
  readOnly: false,
  input: z.object({ role: partnerRoleSchema, partner: partnerInput }),
  run: async (ctx, input) => {
    const partnerId = await createPartner(ctx.tenant, input.role, input.partner);
    return { id: partnerId, url: urls(ctx.baseUrl).partner(input.role, partnerId) };
  },
});

export const updatePartnerTool = organisationTool({
  name: 'update_partner',
  title: 'Update a vendor or customer',
  description:
    'Replace the details of a vendor or customer: send every field you want to keep (the number and role never change).',
  readOnly: false,
  input: z.object({ partnerId: id, partner: partnerInput }),
  run: async (ctx, input) => {
    must(
      await updatePartner(ctx.tenant, input.partnerId, input.partner),
      `partner ${input.partnerId}`
    );
    const partner = await getPartner(ctx.tenant, input.partnerId);
    return {
      id: input.partnerId,
      url: partner ? urls(ctx.baseUrl).partner(partner.role, partner.id) : null,
    };
  },
});

export const createMaterialTool = organisationTool({
  name: 'create_material',
  title: 'Create a material',
  description:
    'Create a material (code, name, metal, typical analysis, replenishment fields). Same rules as the Materials page; the code must be unique.',
  readOnly: false,
  input: z.object({ material: materialInput }),
  run: async (ctx, input) => {
    const materialId = await createMaterial(ctx.tenant, input.material);
    return { id: materialId, url: urls(ctx.baseUrl).material(materialId) };
  },
});

export const updateMaterialTool = organisationTool({
  name: 'update_material',
  title: 'Update a material',
  description: 'Replace the details of a material: send every field you want to keep.',
  readOnly: false,
  input: z.object({ materialId: id, material: materialInput }),
  run: async (ctx, input) => {
    must(
      await updateMaterial(ctx.tenant, input.materialId, input.material),
      'material ' + input.materialId
    );
    return { id: input.materialId, url: urls(ctx.baseUrl).material(input.materialId) };
  },
});

export const createCompanyTool = organisationTool({
  name: 'create_company',
  title: 'Create a company',
  description: 'Create a company (legal entity). Same rules as the Companies page.',
  readOnly: false,
  input: z.object({ company: companyInput }),
  run: async (ctx, input) => {
    const companyId = await createCompany(ctx.tenant, input.company);
    return { id: companyId, url: urls(ctx.baseUrl).company(companyId) };
  },
});

export const updateCompanyTool = organisationTool({
  name: 'update_company',
  title: 'Update a company',
  description: 'Replace the details of a company: send every field you want to keep.',
  readOnly: false,
  input: z.object({ companyId: id, company: companyInput }),
  run: async (ctx, input) => {
    must(
      await updateCompany(ctx.tenant, input.companyId, input.company),
      'company ' + input.companyId
    );
    return { id: input.companyId, url: urls(ctx.baseUrl).company(input.companyId) };
  },
});

// --- prices -----------------------------------------------------------------------------------

export const addPriceTool = organisationTool({
  name: 'add_price',
  title: 'Enter a manual metal price',
  description:
    'Enter one price for a metal reference on a publication day of its calendar (get the referenceId from get_prices). value is a decimal string in the reference unit (USD/t for LME nickel, USD/lb for cobalt). The posting date defaults to today. A date that already has a price, a day the reference does not publish on and a future date (outside test mode) are refused. The price is recorded under your name.',
  readOnly: false,
  input: z.object({
    referenceId: id,
    date: z.string().describe('The quote date, YYYY-MM-DD.'),
    value: z.string().describe('The price as a decimal string, in the reference unit.'),
    postingDate: z.string().optional().describe('YYYY-MM-DD; defaults to today.'),
  }),
  run: async (ctx, input) => {
    const priceId = await addManualPrice(
      ctx.tenant,
      input.referenceId,
      { date: input.date, value: input.value, postingDate: input.postingDate },
      ctx.now()
    );
    must(priceId, 'metal reference ' + input.referenceId);
    return { id: priceId, url: urls(ctx.baseUrl).metalReference(input.referenceId) };
  },
});

// --- process objects --------------------------------------------------------------------------

const body = (description: string) => z.record(z.string(), z.unknown()).describe(description);

export const createContractTool = organisationTool({
  name: 'create_contract',
  title: 'Register a contract',
  description:
    'Register a purchase or sales contract exactly as the contract form does; it also builds the pricing lines and hedging lines. contract: { direction: "purchase"|"sales", partnerId (bp_...), externalNumber?, ourReference?, expectedDeliveryMonth? (YYYY-MM), expectedShipmentMonth?, paymentDaysProvisional?, paymentDaysFinal?, freightReimbursementCap?, holdingTitleDate?, contractType?: "spot"|"term" (a spot contract gets its call-off automatically, one per item; a manual call-off on it is refused), incoterm? (EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP), incotermPlace? (named place as printed, needs incoterm), incotermVersion? (2020 default, or 2010), startDate, endDate, currency, provisionalPct?, spotExchangeRate?, deliveryDate?, fixedCosts?, freightReimbursement?, postingDate?, charges: [{ code, description?, amountPerWmt }], otherConditions?: [{ description, direction?: "deduct"|"add" (default deduct), amount (positive decimal string, a lump sum for the whole contract, no basis), currency? (the contract currency) }], penalties?: [{ elements ("As" or a sum "Pb+Zn"), unit: "pct"|"ppm"|"g_per_dmt", freeLimit, step (above 0), ratePerStep (decimal strings), currency? (the contract currency), rateBasis?: "dmt"|"wmt" (default dmt), rejectionLimit? (above freeLimit), proRata? (boolean), cap?, itemLineNo? (the item the row is for; empty = whole contract) }] (the impurity penalty schedule), containerLimits?: [{ containerType, maxWmt }], items: [{ materialId, quantity (decimal string), unit: "kg"|"lb"|"mt", tolerancePct?, toleranceOption?: "buyer"|"seller", quantityBasis?: "wet_product"|"dry_product"|"contained_metal", quantityBasisElement? (with contained_metal), originCountry? (ISO 3166 alpha-2, e.g. NC), originText? (origin as printed), quality?: [{ element, basis: "NWW"|"NDW", percentage, minPct?, maxPct?, contractualPct? (the figure the contract states, the Contractual stage value) }], pricing: [{ kind?: "final"|"provisional" (every metal needs a final line), qpEvent?: "holding_title_certificate"|"delivery" (with qpOffset instead of a month), metalReferenceId, payablePct, qpRule: "spot"|"first_n_business_days"|"month_average"|"fixed_month", qpN?, qpOffset?, qpMonth?, quantity?, unit? }] }] }. Dates are ISO.',
  readOnly: false,
  input: z.object({ contract: body('The contract, as described above.') }),
  run: async (ctx, input) => {
    const postingDate = await postingDateOf(ctx.tenant, input.contract);
    const contractId = await createContract(ctx.tenant, input.contract, postingDate);
    const direction = input.contract.direction === 'sales' ? 'sales' : 'purchase';
    return { id: contractId, url: urls(ctx.baseUrl).contract(direction, contractId) };
  },
});

export const createCallOffTool = organisationTool({
  name: 'create_call_off',
  title: 'Register a call-off',
  description:
    'Register a call-off of one item of an open contract. callOff: { contractId, itemId, quantity (decimal string), unit: "kg"|"lb"|"mt", callOffDate, quantityBasis?: "wet_product"|"dry_product"|"contained_metal", quantityBasisElement? (e.g. "Ni", only for contained_metal), postingDate? }. Left out, the call-off takes its item\'s quantity basis; another basis is accepted only when the item\'s quality can convert it, else refused with the reason.',
  readOnly: false,
  input: z.object({ callOff: body('The call-off, as described above.') }),
  run: async (ctx, input) => {
    const postingDate = await postingDateOf(ctx.tenant, input.callOff);
    const callOffId = await createCallOff(ctx.tenant, input.callOff, postingDate);
    const created = await getCallOff(ctx.tenant, callOffId);
    return {
      id: callOffId,
      contractId: input.callOff.contractId ?? null,
      quantityBasis: created?.quantityBasis ?? null,
      quantityBasisElement: created?.quantityBasisElement ?? null,
    };
  },
});

export const createDeliveryTool = organisationTool({
  name: 'create_delivery',
  title: 'Register a delivery',
  description:
    'Register a delivery (goods receipt) under a call-off, optionally with what it is declared with before its lots exist (no lot is created). delivery: { callOffId, deliveryDate, containerType?, postingDate?, declaredQuantity? (decimal string, wet weight), declaredUnit?: "kg"|"lb"|"mt" (required with a weight), declaredSource?: "seller_declaration"|"bill_of_lading"|"draft_survey"|"provisional_invoice", declaredH2oPct?, declaredAssays?: [{ element: "Ni", percentage (of the dry weight) }], declaredStageId? (quality stage of the declared assays, default PA), and its shipment references as printed on its documents: blNumber? (bill of lading number), blDate? (YYYY-MM-DD), vessel? (vessel or conveyance name), shipmentNumber?, placeOfLoading? }. An invoice that prints the same B/L number, shipment number or vessel is matched to this delivery. Leave out what is not known: it stays null, never 0. While the delivery has no lots its declared contained metal counts in exposure and hedging; its lots replace it.',
  readOnly: false,
  input: z.object({ delivery: body('The delivery, as described above.') }),
  run: async (ctx, input) => {
    const postingDate = await postingDateOf(ctx.tenant, input.delivery);
    return { id: await createDelivery(ctx.tenant, input.delivery, postingDate) };
  },
});

export const createLotTool = organisationTool({
  name: 'create_lot',
  title: 'Register a lot',
  description:
    'Register a lot of a delivery with its weight and metal content; it also updates the hedging lines. lot: { deliveryId, nww (decimal string, wet weight), unit?: "kg"|"lb"|"mt", h2oPct, ndw?, storageLocationId, deliveryDate, postingDate?, elements: [{ element: "Ni", percentage }] }.',
  readOnly: false,
  input: z.object({ lot: body('The lot, as described above.') }),
  run: async (ctx, input) => {
    const postingDate = await postingDateOf(ctx.tenant, input.lot);
    return { id: await createLot(ctx.tenant, input.lot, postingDate) };
  },
});

export const createAnalysisTool = organisationTool({
  name: 'create_analysis',
  title: 'Register an analysis',
  description:
    'Register the analysis of a lot under one active quality stage (PA, FA, ...), one per lot and stage. analysis: { lotId, stageId, inspectionLotId?, analysisDate, postingDate?, elements: [{ element: "Ni", percentage, basis: "NWW"|"NDW" }] }.',
  readOnly: false,
  input: z.object({ analysis: body('The analysis, as described above.') }),
  run: async (ctx, input) => {
    const postingDate = await postingDateOf(ctx.tenant, input.analysis);
    return { id: await createAnalysis(ctx.tenant, input.analysis, postingDate) };
  },
});

// --- valuation and settings -------------------------------------------------------------------

export const startValuationRunTool = organisationTool({
  name: 'start_valuation_run',
  title: 'Start a valuation run',
  description:
    'Start a valuation run (simulation) on a run date, exactly as the Valuation Run button does: it is saved, calculated in the background, and its Metal Report is read with get_metal_report once the status is done. scope (all optional): { companyId (needed when the organisation has several), metals: ["Nickel"], contractId, periodFrom, periodTo, includeKnown }.',
  readOnly: false,
  input: z.object({
    runDate: z.string().describe('YYYY-MM-DD: today, past or future.'),
    scope: z.record(z.string(), z.unknown()).optional(),
  }),
  run: async (ctx, input) => {
    const parsed = startRunInput.parse({ runDate: input.runDate, scope: input.scope ?? {} });
    const run = await startRun(ctx.tenant, parsed, { today: ctx.now().toISOString().slice(0, 10) });
    await ctx.runInBackground(() => processRun(ctx.tenant, run.id, { now: ctx.now }));
    return {
      run: (await getRun(ctx.tenant, run.id)) ?? run,
      url: urls(ctx.baseUrl).metalReport(run.id),
    };
  },
});

const settableKeys = parameterKeys.filter((k) => !unitRuleKeys.includes(k));

export const setParameterTool = organisationTool({
  name: 'set_parameter',
  title: 'Change an organisation parameter (admins only)',
  description: `Change an organisation parameter, such as the three-way-match tolerance in %. Admins only: a member gets an error. The change is logged with the old and new value. Keys: ${settableKeys.join(', ')}.`,
  readOnly: false,
  input: z.object({
    key: z.enum(settableKeys as [ParameterKey, ...ParameterKey[]]),
    value: z.union([z.string(), z.number()]),
  }),
  run: async (ctx, input) => {
    const stored = await setParameter(ctx.tenant, input.key, input.value);
    return { key: input.key, value: String(stored), url: `${ctx.baseUrl}/settings/parameters` };
  },
});

export const writeTools = [
  createPartnerTool,
  updatePartnerTool,
  createMaterialTool,
  updateMaterialTool,
  createCompanyTool,
  updateCompanyTool,
  addPriceTool,
  createContractTool,
  createCallOffTool,
  createDeliveryTool,
  createLotTool,
  createAnalysisTool,
  startValuationRunTool,
  setParameterTool,
  createDocumentDraftTool,
  addReadingRuleTool,
  updateReadingRuleTool,
];
