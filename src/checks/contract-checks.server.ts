import { getContract } from '../contracts/contracts.server.js';
import { listDeliveries } from '../deliveries/deliveries.server.js';
import { listContractInvoices } from '../invoices/invoices.server.js';
import { threeWayMatchTolerance } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { ContractChecks } from './contract-checks.js';
import { checkReceipt, receiptThreshold } from './receipt.server.js';
import { checkContractSpec } from './spec.server.js';
import { threeWayMatch } from './three-way.server.js';

export type { ContractChecks };

/** The spec check, the goods receipt checks and the three-way matches of one contract. */
export async function getContractChecks(
  tenant: Tenant,
  contractId: string
): Promise<ContractChecks | null> {
  if (!(await getContract(tenant, contractId))) return null;
  const [spec, deliveries, invoices, tolerancePct, receiptThresholdPct] = await Promise.all([
    checkContractSpec(tenant, contractId),
    listDeliveries(tenant, { contractId }),
    listContractInvoices(tenant, contractId),
    threeWayMatchTolerance(tenant),
    receiptThreshold(tenant),
  ]);
  if (!spec) return null;
  const receipts = (await Promise.all(deliveries.map((d) => checkReceipt(tenant, d.id)))).flatMap(
    (r) => (r ? [r] : [])
  );
  const matches = (await Promise.all(invoices.map((i) => threeWayMatch(tenant, i.id)))).flatMap(
    (m) => (m ? [m] : [])
  );
  return { tolerancePct, receiptThresholdPct, spec, receipts, matches };
}
