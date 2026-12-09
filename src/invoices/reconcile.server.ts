import { threeWayMatch } from '../checks/three-way.server.js';
import { getContract } from '../contracts/contracts.server.js';
import { threeWayMatchTolerance } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { getInvoice, listInvoices } from './invoices.server.js';
import {
  matchStatusOf,
  settlementOf,
  type InvoiceListRow,
  type InvoiceReconciliation,
  type SettledInvoice,
  type Settlement,
} from './reconcile.js';

/**
 * Every purchase invoice of the organisation with its vendor and the status of its three-way match
 * (the match itself: src/checks/three-way.server.ts). Another organisation's invoices never appear.
 */
export async function listPurchaseInvoiceRows(tenant: Tenant): Promise<InvoiceListRow[]> {
  const invoices = await listInvoices(tenant, { direction: 'purchase' });
  const tolerancePct = await threeWayMatchTolerance(tenant);
  const contracts = new Map<string, { partnerId: string; vendor: string }>();
  const rows: InvoiceListRow[] = [];
  for (const inv of invoices) {
    if (!contracts.has(inv.contractId)) {
      const c = await getContract(tenant, inv.contractId);
      if (c) contracts.set(inv.contractId, { partnerId: c.partnerId, vendor: c.partnerName });
    }
    const contract = contracts.get(inv.contractId);
    if (!contract) continue;
    const match = await threeWayMatch(tenant, inv.id, { tolerancePct });
    const { status, text } = matchStatusOf(match);
    rows.push({
      id: inv.id,
      number: inv.number,
      externalNumber: inv.externalNumber,
      kind: inv.kind,
      partnerId: contract.partnerId,
      vendor: contract.vendor,
      contractId: inv.contractId,
      contractNumber: inv.contractNumber,
      deliveryId: inv.deliveryId,
      deliveryNumber: inv.deliveryNumber,
      invoiceDate: inv.invoiceDate,
      currency: inv.currency,
      total: inv.total,
      matchStatus: status,
      matchText: text,
      flagged: match?.flagged ?? 0,
    });
  }
  return rows;
}

/**
 * One purchase invoice: its three-way match (quantity incl. water %, assays against the analysis and
 * against the lots) and, for a final invoice, its settlement. Null for another organisation's
 * invoice, a sales invoice or an unknown id.
 */
export async function getInvoiceReconciliation(
  tenant: Tenant,
  invoiceId: string
): Promise<InvoiceReconciliation | null> {
  const invoice = await getInvoice(tenant, invoiceId);
  if (!invoice || invoice.direction !== 'purchase') return null;
  const contract = await getContract(tenant, invoice.contractId);
  if (!contract) return null;
  const tolerancePct = await threeWayMatchTolerance(tenant);
  const match = await threeWayMatch(tenant, invoice.id, { tolerancePct });
  if (!match) return null;
  const { status, text } = matchStatusOf(match);

  let settlement: Settlement | null = null;
  if (invoice.kind === 'final') {
    const provisional = (await listInvoices(tenant, { contractId: invoice.contractId })).filter(
      (i) => i.kind === 'provisional'
    );
    // The same rule as when the final invoice is created: the one it names, else all of its delivery.
    const settled = invoice.settlesInvoiceId
      ? provisional.filter((i) => i.id === invoice.settlesInvoiceId)
      : provisional.filter((i) => i.deliveryId === invoice.deliveryId);
    const rows: SettledInvoice[] = settled.map((i) => ({
      id: i.id,
      number: i.number,
      externalNumber: i.externalNumber,
      invoiceDate: i.invoiceDate,
      currency: i.currency,
      total: i.total,
      amountDue: i.amountDue,
    }));
    settlement = settlementOf(
      invoice,
      rows,
      invoice.settlesInvoiceId ? 'tied' : rows.length > 0 ? 'delivery' : 'none',
      tolerancePct
    );
  }

  return {
    id: invoice.id,
    number: invoice.number,
    externalNumber: invoice.externalNumber,
    kind: invoice.kind,
    invoiceDate: invoice.invoiceDate,
    currency: invoice.currency,
    total: invoice.total,
    amountDue: invoice.amountDue,
    vendor: contract.partnerName,
    contractId: contract.id,
    contractNumber: contract.number,
    deliveryId: invoice.deliveryId,
    deliveryNumber: invoice.deliveryNumber,
    matchStatus: status,
    matchText: text,
    match,
    settlement,
  };
}
