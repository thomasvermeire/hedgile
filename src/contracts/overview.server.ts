import {
  getContractTotals,
  getDeliveryTotals,
  listCallOffs,
  listDeliveries,
  listLots,
} from '../deliveries/deliveries.server.js';
import { listContractInvoices } from '../invoices/invoices.server.js';
import {
  getActiveQuality,
  listAnalyses,
  listCertificates,
  listInspectionLots,
} from '../quality/analysis.server.js';
import { listMetalPricingLines } from '../hedging/hedging.server.js';
import { listHedgingLineRows } from '../hedging/overview.server.js';
import { getParameter } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { getContract, listPricingLines } from './contracts.server.js';
import { listContractChanges } from './changes.server.js';
import { listDocuments } from './documents.server.js';
import type { DocumentInfo } from './documents.js';
import type { ContractOverview } from './overview.js';
import { contractPenalties, penaltySourcesOf } from './penalty-engine.js';

/**
 * Everything about one contract in one read: header, items, call-offs, deliveries and lots with
 * their roll-ups, quality, invoices, pricing lines and documents. Null when the contract is not
 * this organisation's.
 */
export async function getContractOverview(
  tenant: Tenant,
  contractId: string
): Promise<ContractOverview | null> {
  const contract = await getContract(tenant, contractId);
  if (!contract) return null;
  const [
    totals,
    callOffs,
    deliveries,
    lots,
    inspectionLots,
    analyses,
    certificates,
    invoices,
    pricingLines,
    metalPricingLines,
    hedging,
    changes,
  ] = await Promise.all([
    getContractTotals(tenant, contractId),
    listCallOffs(tenant, { contractId }),
    listDeliveries(tenant, { contractId }),
    listLots(tenant, { contractId }),
    listInspectionLots(tenant, { contractId }),
    listAnalyses(tenant, { contractId }),
    listCertificates(tenant, { contractId }),
    listContractInvoices(tenant, contractId),
    listPricingLines(tenant, contractId),
    listMetalPricingLines(tenant, { contractId }),
    listHedgingLineRows(tenant, { contractId }),
    listContractChanges(tenant, contractId),
  ]);
  const deliveryTotals = await Promise.all(
    deliveries.map(async (d) => ({
      deliveryId: d.id,
      totals: await getDeliveryTotals(tenant, d.id),
    }))
  );
  const activeQuality = (
    await Promise.all(
      lots.map(async (lot) => ({ lotId: lot.id, quality: await getActiveQuality(tenant, lot.id) }))
    )
  ).flatMap(({ lotId, quality }) => (quality ? [{ lotId, quality }] : []));
  const owners = [
    ['contract', contractId],
    ...deliveries.map((d) => ['delivery', d.id] as const),
    ...analyses.map((a) => ['analysis', a.id] as const),
    ...invoices.map((i) => ['invoice', i.id] as const),
  ] as const;
  const documents: DocumentInfo[] = (
    await Promise.all(owners.map(([type, id]) => listDocuments(tenant, type, id)))
  )
    .flat()
    .map(({ r2Key: _r2Key, ...doc }) => doc as DocumentInfo);
  return {
    contract,
    totals,
    callOffs,
    deliveries,
    deliveryTotals,
    lots,
    inspectionLots,
    analyses,
    certificates,
    activeQuality,
    invoices,
    pricingLines,
    metalPricingLines,
    priceDecimals: await getParameter(tenant, 'price_display_decimals'),
    quantityDecimals: await getParameter(tenant, 'quantity_display_decimals'),
    hedgingLines: hedging.lines,
    changes,
    documents,
    // worked out from what is loaded above: no extra database call
    penalties: contractPenalties(
      contract,
      penaltySourcesOf({ contract, callOffs, deliveries, lots, analyses })
    ),
  };
}
