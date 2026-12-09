/**
 * What Home shows: one summary of the signed-in organisation, built from the feature modules' own
 * reads (prices, hedging, contracts, deliveries, Recent changes) and a few tenant-scoped counts.
 * Business rules only: no Hono, no React.
 *
 * Definitions (owner may change them here only):
 * - a "document" for the checklist is any extraction draft, whatever its status;
 * - "document drafts to check": drafts still waiting, of a kind Laimon or Claude has read (not the
 *   unread `document` kind, not invoices);
 * - "lots waiting for a quality analysis": lots whose assay status is `awaiting`, no active PA or FA;
 * - "invoices to confirm": invoice drafts (extraction drafts of kind invoice) still waiting;
 * - "open contract": status open; "next due": call-offs and deliveries of open contracts dated today or later;
 * - hedging: KNOWN quantity is priced, LAST KNOWN and UNPRICED quantity is open, reversals cancel their line.
 */
import { listRecentChanges } from '../access/changes.server.js';
import { listContracts } from '../contracts/contracts.server.js';
import { listCallOffs, listDeliveries, listLots } from '../deliveries/deliveries.server.js';
import { listHedgingLineRows } from '../hedging/overview.server.js';
import { today } from '../posting/dates.js';
import { priceDifference, priceUnitLabel, trend } from '../prices/price-units.js';
import { listPrices, priceOn } from '../prices/prices.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, div, mul, roundTo, toDecimalString, type Amount } from '../units/decimal.js';
import { unitsPerKg, type Unit } from '../units/units.js';
import {
  ACTIVITY_LIMIT,
  HOME_PATHS,
  type HomeContracts,
  type HomeDue,
  type HomeHedge,
  type HomePrice,
  type HomeSummary,
  type SetupStep,
  type WaitingItem,
} from './home.js';

interface CountRow {
  companies: number;
  materials: number;
  customers: number;
  vendors: number;
  contracts: number;
  documents: number;
  drafts: number;
  invoiceDrafts: number;
}

const NO_COUNTS: CountRow = {
  companies: 0,
  materials: 0,
  customers: 0,
  vendors: 0,
  contracts: 0,
  documents: 0,
  drafts: 0,
  invoiceDrafts: 0,
};

async function countRows(tenant: Tenant): Promise<CountRow> {
  const row = await tenant.db.first<CountRow>(
    `SELECT (SELECT COUNT(*) FROM companies WHERE organisation_id = $1)::int AS "companies",
            (SELECT COUNT(*) FROM materials WHERE organisation_id = $1)::int AS "materials",
            (SELECT COUNT(*) FROM business_partners WHERE organisation_id = $1 AND role = 'customer')::int AS "customers",
            (SELECT COUNT(*) FROM business_partners WHERE organisation_id = $1 AND role = 'vendor')::int AS "vendors",
            (SELECT COUNT(*) FROM contracts WHERE organisation_id = $1)::int AS "contracts",
            (SELECT COUNT(*) FROM extraction_drafts WHERE organisation_id = $1)::int AS "documents",
            (SELECT COUNT(*) FROM extraction_drafts WHERE organisation_id = $1 AND status = 'draft'
               AND kind NOT IN ('invoice', 'document'))::int AS "drafts",
            (SELECT COUNT(*) FROM extraction_drafts WHERE organisation_id = $1 AND status = 'draft'
               AND kind = 'invoice')::int AS "invoiceDrafts"`,
    [tenant.organisationId]
  );
  return row ?? NO_COUNTS;
}

function setupSteps(c: CountRow): SetupStep[] {
  const step = (key: SetupStep['key'], label: string, count: number, to: string): SetupStep => ({
    key,
    label,
    done: count > 0,
    count,
    to,
  });
  return [
    step('companies', 'Companies', c.companies, `${HOME_PATHS.companies}/new`),
    step('materials', 'Materials', c.materials, `${HOME_PATHS.materials}/new`),
    step('customers', 'Customers', c.customers, `${HOME_PATHS.customers}/new`),
    step('vendors', 'Vendors', c.vendors, `${HOME_PATHS.vendors}/new`),
    step('contract', 'First contract', c.contracts, HOME_PATHS.newContract),
    step('document', 'First document', c.documents, HOME_PATHS.documents),
  ];
}

async function lotsAwaitingAnalysis(tenant: Tenant): Promise<number> {
  const lots = await listLots(tenant);
  return lots.filter((l) => l.assayStatus === 'awaiting').length;
}

function waitingItems(c: CountRow, lots: number): WaitingItem[] {
  const one = (n: number, singular: string, plural: string) => (n === 1 ? singular : plural);
  return [
    {
      key: 'drafts',
      count: c.drafts,
      label: one(c.drafts, 'Document draft to check', 'Document drafts to check'),
      where: 'Process › Documents',
      to: HOME_PATHS.documents,
    },
    {
      key: 'lots',
      count: lots,
      label: one(lots, 'Lot waiting for a quality analysis', 'Lots waiting for a quality analysis'),
      where: 'Process › Quality › Analysis',
      to: HOME_PATHS.quality,
    },
    {
      key: 'invoices',
      count: c.invoiceDrafts,
      label: one(c.invoiceDrafts, 'Invoice to confirm', 'Invoices to confirm'),
      where: 'Process › Purchasing › Invoices',
      to: HOME_PATHS.invoices,
    },
  ];
}

/** One row per active reference: its latest price that is not under review, and the one before it. */
async function latestPrices(tenant: Tenant, now: Date): Promise<HomePrice[]> {
  const references = await tenant.db.query<{ id: string; name: string; unit: Unit }>(
    `SELECT id, name, price_unit AS unit FROM metal_references
      WHERE organisation_id = $1 AND active = TRUE ORDER BY metal, name`,
    [tenant.organisationId]
  );
  const todayIso = today(now);
  const rows: HomePrice[] = [];
  for (const ref of references) {
    const prices = (await listPrices(tenant, ref.id, ref.unit)).filter(
      (p) => p.review?.status !== 'flagged'
    );
    const [latest, previous] = prices;
    if (!latest) continue;
    const known = await priceOn(tenant, ref.id, todayIso);
    rows.push({
      referenceId: ref.id,
      name: ref.name,
      value: latest.value,
      unitLabel: priceUnitLabel(ref.unit),
      change: previous
        ? {
            direction: trend(latest.valueKg, previous.valueKg),
            size: priceDifference(latest.value, previous.value),
          }
        : null,
      date: latest.date,
      status: known?.status === 'KNOWN' && known.date === latest.date ? 'known' : 'last_known',
      to: `/market-data/metals/${encodeURIComponent(ref.id)}`,
    });
  }
  return rows;
}

const mt = (kg: Amount): string => toDecimalString(roundTo(mul(kg, amount(unitsPerKg.mt)), 2), 2);

async function hedgingPosition(tenant: Tenant): Promise<HomeHedge[]> {
  const { lines } = await listHedgingLineRows(tenant);
  const byMetal = new Map<string, { priced: Amount; open: Amount }>();
  for (const line of lines) {
    const entry = byMetal.get(line.metal) ?? { priced: amount('0'), open: amount('0') };
    if (line.status === 'KNOWN') entry.priced = add(entry.priced, amount(line.quantityKg));
    else entry.open = add(entry.open, amount(line.quantityKg));
    byMetal.set(line.metal, entry);
  }
  const positive = (a: Amount): Amount => (a.num > 0n ? a : amount('0'));
  return [...byMetal.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([metal, v]) => {
      const priced = positive(v.priced);
      const open = positive(v.open);
      const total = add(priced, open);
      const pricedPct =
        total.num === 0n
          ? 0
          : Number(toDecimalString(roundTo(div(mul(priced, amount('100')), total), 0), 0));
      return { metal, pricedMt: mt(priced), unpricedMt: mt(open), pricedPct };
    })
    .filter((h) => h.pricedMt !== '0.00' || h.unpricedMt !== '0.00');
}

const sideSlug = (direction: 'purchase' | 'sales'): string =>
  direction === 'purchase' ? 'purchasing' : 'sales';

async function openContracts(tenant: Tenant, now: Date): Promise<HomeContracts> {
  const contracts = (await listContracts(tenant)).filter((c) => c.status === 'open');
  const openIds = new Set(contracts.map((c) => c.id));
  const todayIso = today(now);
  const due: HomeDue[] = [];
  for (const o of await listCallOffs(tenant)) {
    if (openIds.has(o.contractId) && o.callOffDate >= todayIso)
      due.push({
        kind: 'call-off',
        what: `Call-off ${o.number}`,
        date: o.callOffDate,
        to: `/process/${sideSlug(o.direction)}/call-offs`,
      });
  }
  for (const d of await listDeliveries(tenant)) {
    if (openIds.has(d.contractId) && d.deliveryDate >= todayIso)
      due.push({
        kind: 'delivery',
        what: `Delivery ${d.number}`,
        date: d.deliveryDate,
        to: `/process/${sideSlug(d.direction)}/deliveries`,
      });
  }
  due.sort((a, b) => a.date.localeCompare(b.date) || a.what.localeCompare(b.what));
  return {
    purchase: contracts.filter((c) => c.direction === 'purchase').length,
    sales: contracts.filter((c) => c.direction === 'sales').length,
    next: due.slice(0, 2),
  };
}

/** The whole Home summary of the tenant's organisation. Recent activity is for admins only. */
export async function getHomeSummary(tenant: Tenant, now: Date = new Date()): Promise<HomeSummary> {
  const counts = await countRows(tenant);
  const [lots, prices, hedging, contracts, activity] = await Promise.all([
    lotsAwaitingAnalysis(tenant),
    latestPrices(tenant, now),
    hedgingPosition(tenant),
    openContracts(tenant, now),
    tenant.role === 'admin' ? listRecentChanges(tenant, { limit: ACTIVITY_LIMIT }) : null,
  ]);
  return {
    setup: setupSteps(counts),
    waiting: waitingItems(counts, lots),
    prices,
    hedging,
    contracts,
    activity,
    counts: {
      companies: counts.companies,
      materials: counts.materials,
      customers: counts.customers,
      vendors: counts.vendors,
    },
  };
}
