import { getContract } from '../contracts/contracts.server.js';
import { listDeliveries } from '../deliveries/deliveries.server.js';
import { threeWayMatchTolerance } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { ContractChecks } from './contract-checks.js';
import { checkReceipt, receiptThreshold } from './receipt.server.js';
import { checkContractSpec } from './spec.server.js';

export type { ContractChecks };

/** The spec check and the goods receipt checks of one contract. */
export async function getContractChecks(
  tenant: Tenant,
  contractId: string
): Promise<ContractChecks | null> {
  if (!(await getContract(tenant, contractId))) return null;
  const [spec, deliveries, tolerancePct, receiptThresholdPct] = await Promise.all([
    checkContractSpec(tenant, contractId),
    listDeliveries(tenant, { contractId }),
    threeWayMatchTolerance(tenant),
    receiptThreshold(tenant),
  ]);
  if (!spec) return null;
  const receipts = (await Promise.all(deliveries.map((d) => checkReceipt(tenant, d.id)))).flatMap(
    (r) => (r ? [r] : [])
  );
  return { tolerancePct, receiptThresholdPct, spec, receipts };
}
