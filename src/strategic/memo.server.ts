/**
 * The auditor memo for a strategic inventory increase. Hedgile works out the figures (the pipeline of the metal
 * for the company, from purchase to sale, and the selection); Laimon only writes the justification text from
 * them and never a figure of its own. Without Laimon (switched off, busy, declined) Hedgile's own template
 * stands (`source: 'rules'`). The user edits the memo and stores it with the build-up.
 */
import Anthropic from '@anthropic-ai/sdk';
import {
  chat,
  LaimonDeclinedError,
  LaimonUnavailableError,
  type LaimonDeps,
} from '../laimon/claude.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, sub, toDecimalString, type Amount } from '../units/decimal.js';
import { companyScope, requireCompanyAndMetal } from './eligible.server.js';
import { previewBuild } from './build.server.js';
import type { BuildPreview, LotSelection, MemoDraft, Pipeline } from './strategic.js';

/** Asks Laimon; injectable so tests need no network. */
export type Ask = (prompt: string) => Promise<string>;

const kg = (a: Amount) => toDecimalString(a, 5);

interface SideRow {
  side: 'buy' | 'sell';
  contracts: number;
  delivered: string;
  notDelivered: string;
}

/** The pipeline of a metal for a company: net kg of the physical hedging lines per side, delivered or not on `asOf`. */
export async function getPipeline(
  tenant: Tenant,
  companyId: string,
  metalName: string,
  asOf: string
): Promise<Pipeline> {
  const { companyName, metal } = await requireCompanyAndMetal(tenant, companyId, metalName);
  const rows = await tenant.db.query<SideRow>(
    `SELECT CASE c.direction WHEN 'purchase' THEN 'buy' ELSE 'sell' END AS side,
            COUNT(DISTINCT c.id)::int AS contracts,
            COALESCE(SUM(h.quantity_kg) FILTER (
              WHERE COALESCE(l.delivery_date, c.delivery_date, c.start_date) <= $4), 0)::text AS delivered,
            COALESCE(SUM(h.quantity_kg) FILTER (
              WHERE COALESCE(l.delivery_date, c.delivery_date, c.start_date) > $4), 0)::text AS "notDelivered"
       FROM metal_hedging_lines h
       JOIN pricing_lines pl ON pl.id = h.pricing_line_id AND pl.organisation_id = h.organisation_id
       JOIN contracts c ON c.id = pl.contract_id AND c.organisation_id = h.organisation_id
       LEFT JOIN lots l ON l.id = h.lot_id AND l.organisation_id = h.organisation_id
       LEFT JOIN storage_locations sl ON sl.id = l.storage_location_id AND sl.organisation_id = h.organisation_id
       LEFT JOIN plants p ON p.id = sl.plant_id AND p.organisation_id = h.organisation_id
      WHERE h.organisation_id = $1 AND lower(pl.metal) = lower($3) AND pl.line_kind = 'physical'
        AND ${companyScope('$2')}
      GROUP BY c.direction`,
    [tenant.organisationId, companyId, metal, asOf]
  );
  const side = (name: 'buy' | 'sell') => {
    const row = rows.find((r) => r.side === name);
    const delivered = amount(row?.delivered ?? '0');
    const notDelivered = amount(row?.notDelivered ?? '0');
    return {
      contracts: row?.contracts ?? 0,
      deliveredKg: kg(delivered),
      notDeliveredKg: kg(notDelivered),
      totalKg: kg(add(delivered, notDelivered)),
    };
  };
  const purchases = side('buy');
  const sales = side('sell');
  const strategic = await tenant.db.first<{ kg: string | null }>(
    `SELECT SUM(total_kg)::text AS kg FROM strategic_builds
      WHERE organisation_id = $1 AND company_id = $2 AND lower(metal) = lower($3)`,
    [tenant.organisationId, companyId, metal]
  );
  return {
    metal,
    companyName,
    purchases,
    sales,
    stockKg: kg(sub(amount(purchases.deliveredKg), amount(sales.deliveredKg))),
    strategicKg: kg(amount(strategic?.kg ?? '0')),
  };
}

function figures(pipeline: Pipeline, preview: BuildPreview): string[] {
  const lots = preview.lots.map(
    (l) =>
      `- lot ${l.lotNumber} (contract ${l.contractNumber}): ${l.metalKg} kg of ${preview.metal} at ${Number(l.unitPrice).toFixed(4)} USD/kg = ${l.valueUsd} USD`
  );
  return [
    `Company: ${pipeline.companyName}. Metal: ${pipeline.metal}.`,
    `Purchases: ${pipeline.purchases.contracts} contract(s), ${pipeline.purchases.totalKg} kg of metal in total (${pipeline.purchases.deliveredKg} kg delivered, ${pipeline.purchases.notDeliveredKg} kg still to be delivered).`,
    `Sales: ${pipeline.sales.contracts} contract(s), ${pipeline.sales.totalKg} kg of metal in total (${pipeline.sales.deliveredKg} kg delivered, ${pipeline.sales.notDeliveredKg} kg still to be delivered).`,
    `Stock before this build-up (purchases delivered less sales delivered): ${pipeline.stockKg} kg. Already strategic: ${pipeline.strategicKg} kg.`,
    `Selected for the strategic inventory (final in quantity and price, cheapest first):`,
    ...lots,
    `Total: ${preview.totalKg} kg of ${preview.metal}, value ${preview.totalValueUsd} USD (average ${preview.averagePrice} USD/kg).`,
  ];
}

/** Hedgile's own memo, from the same figures: used when Laimon cannot write it. */
export function ruleMemo(pipeline: Pipeline, preview: BuildPreview): string {
  return [
    `Memo to the auditor: strategic inventory increase of ${preview.metal} for ${pipeline.companyName}`,
    '',
    `Request: move ${preview.totalKg} kg of ${preview.metal} (${preview.lots.length} lot(s), value ${preview.totalValueUsd} USD, average ${preview.averagePrice} USD/kg) from trading inventory to the strategic inventory.`,
    '',
    `Pipeline of ${preview.metal} for ${pipeline.companyName}: purchases ${pipeline.purchases.totalKg} kg over ${pipeline.purchases.contracts} contract(s), of which ${pipeline.purchases.deliveredKg} kg delivered; sales ${pipeline.sales.totalKg} kg over ${pipeline.sales.contracts} contract(s), of which ${pipeline.sales.deliveredKg} kg delivered. Stock before this build-up: ${pipeline.stockKg} kg; already strategic: ${pipeline.strategicKg} kg.`,
    '',
    'The lots are purchased, final in quantity (final analysis) and in price (every pricing line fixed), and are the lowest-priced lots available:',
    ...preview.lots.map(
      (l) => `- ${l.lotNumber} (${l.contractNumber}): ${l.metalKg} kg, ${l.valueUsd} USD`
    ),
    '',
    'The auditor must approve this increase before it takes effect.',
  ].join('\n');
}

function prompt(pipeline: Pipeline, preview: BuildPreview): string {
  return [
    'Write a short memo (at most 250 words, plain text, no markdown) to the auditor that justifies increasing the strategic inventory of a metal, for a metal trading company.',
    'Argue from the whole pipeline of this metal for this company, from purchases to sales, and why these lots (final in quantity and price, lowest prices first) are the ones to move. End by saying the auditor must approve the increase.',
    'Use only the figures below; never invent or calculate other figures, and do not state causes as facts.',
    '',
    ...figures(pipeline, preview),
  ].join('\n');
}

/**
 * Drafts the memo for a selection. Laimon writes the text; the figures come from the rules. Nothing is stored:
 * the user edits the text and books it with the build-up.
 */
export async function draftMemo(
  tenant: Tenant,
  ask: Ask,
  selection: LotSelection,
  asOf: string
): Promise<MemoDraft> {
  const preview = await previewBuild(tenant, selection);
  const pipeline = await getPipeline(tenant, preview.companyId, preview.metal, asOf);
  try {
    const text = (await ask(prompt(pipeline, preview))).trim();
    if (text) return { memo: text, source: 'laimon', pipeline };
  } catch (error) {
    if (!(
      error instanceof LaimonUnavailableError ||
      error instanceof LaimonDeclinedError ||
      error instanceof Anthropic.APIError
    )) {
      throw error;
    }
  }
  return { memo: ruleMemo(pipeline, preview), source: 'rules', pipeline };
}

/** The real Laimon: one chat turn. */
export function laimonMemoAsk(deps: LaimonDeps, organisation: string): Ask {
  return (text) =>
    chat(deps, [{ role: 'user', content: text }], { organisation, page: 'Strategic inventory' });
}
