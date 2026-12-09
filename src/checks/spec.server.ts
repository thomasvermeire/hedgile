import { getContract, listContractItems } from '../contracts/contracts.server.js';
import { listCallOffs, listDeliveries, listLots } from '../deliveries/deliveries.server.js';
import { getActiveQuality } from '../quality/analysis.server.js';
import { contractualLimits, MOISTURE, MOISTURE_BASIS } from '../quality/contractual.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  checkAgainstLimits,
  isProblem,
  type ContractSpecCheck,
  type LotSpecCheck,
} from './spec.js';

/**
 * Every lot of a contract: the quality it is valued on (FA, else PA, else TA) compared element by
 * element with the contract's quality limits of the lot's item. Reads only; null when the contract
 * is not this organisation's.
 */
export async function checkContractSpec(
  tenant: Tenant,
  contractId: string,
  filter: { lotId?: string } = {}
): Promise<ContractSpecCheck | null> {
  if (!(await getContract(tenant, contractId))) return null;
  const [items, callOffs, deliveries, allLots] = await Promise.all([
    listContractItems(tenant, contractId),
    listCallOffs(tenant, { contractId }),
    listDeliveries(tenant, { contractId }),
    listLots(tenant, { contractId }),
  ]);
  const lots = filter.lotId ? allLots.filter((l) => l.id === filter.lotId) : allLots;
  const checks: LotSpecCheck[] = [];
  for (const lot of lots) {
    const delivery = deliveries.find((d) => d.id === lot.deliveryId);
    const callOff = callOffs.find((c) => c.id === delivery?.callOffId);
    const item = items.find((i) => i.id === callOff?.itemId);
    const quality = await getActiveQuality(tenant, lot.id);
    // The limits are the item's Contractual analysis. A moisture limit is also checked against the
    // lot's own H2O % when the compared analysis does not state moisture.
    const analysed = [...(quality?.lines ?? [])];
    if (!analysed.some((a) => a.element === MOISTURE)) {
      analysed.push({ element: MOISTURE, percentage: lot.h2oPct, basis: MOISTURE_BASIS });
    }
    const lines = checkAgainstLimits(contractualLimits(item?.quality ?? []), analysed);
    checks.push({
      lotId: lot.id,
      lotNumber: lot.number,
      deliveryId: lot.deliveryId,
      deliveryNumber: lot.deliveryNumber,
      stageCode: quality?.stage?.code ?? null,
      source: quality?.source ?? 'none',
      lines,
      withinSpec: !lines.some((l) => isProblem(l.status)),
    });
  }
  return {
    contractId,
    lots: checks,
    outOfSpecLots: checks.filter((c) => !c.withinSpec).length,
  };
}
