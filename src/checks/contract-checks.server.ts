import { getContract } from '../contracts/contracts.server.js';
import { threeWayMatchTolerance } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { ContractChecks } from './contract-checks.js';
import { checkContractSpec } from './spec.server.js';

export type { ContractChecks };

/** The checks of one contract: its lots' analyses against the contract quality limits. */
export async function getContractChecks(
  tenant: Tenant,
  contractId: string
): Promise<ContractChecks | null> {
  if (!(await getContract(tenant, contractId))) return null;
  const [spec, tolerancePct] = await Promise.all([
    checkContractSpec(tenant, contractId),
    threeWayMatchTolerance(tenant),
  ]);
  return spec ? { tolerancePct, spec } : null;
}
