import { listContractItems, listContracts } from '../contracts/contracts.server.js';
import type { ContractListRow } from '../contracts/contracts.js';
import { getContractTotals } from '../deliveries/deliveries.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { formatNumber } from '../ui/format.js';
import { add, amount, toDecimalString, type Amount } from '../units/decimal.js';
import { convertText, type Unit } from '../units/units.js';
import type { RelatedContract } from './related-contracts.js';

const trim = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value);

async function card(
  tenant: Tenant,
  contract: ContractListRow,
  materialId: string | null
): Promise<RelatedContract> {
  const items = (await listContractItems(tenant, contract.id)).filter(
    (item) => materialId === null || item.materialId === materialId
  );
  const perUnit = new Map<Unit, Amount>();
  for (const item of items) {
    perUnit.set(item.unit, add(perUnit.get(item.unit) ?? amount('0'), amount(item.quantity)));
  }
  const quantity = [...perUnit.entries()]
    .map(([unit, total]) => `${formatNumber(toDecimalString(total))} ${unit}`)
    .join(', ');
  const { nwwKg } = await getContractTotals(tenant, contract.id);
  const only = perUnit.size === 1 ? [...perUnit.keys()][0] : undefined;
  const delivered =
    only !== undefined
      ? `${formatNumber(trim(convertText({ quantity: nwwKg, from: 'kg', to: only })))} ${only}`
      : `${formatNumber(trim(nwwKg))} kg`;
  return {
    id: contract.id,
    number: contract.number,
    direction: contract.direction,
    status: contract.status,
    partnerName: contract.partnerName,
    materials: [...new Set(items.map((i) => i.materialName))],
    startDate: contract.startDate,
    endDate: contract.endDate,
    quantity,
    delivered,
  };
}

/** The contracts of one vendor or customer of this organisation (none for another organisation's). */
export async function listContractsOfPartner(
  tenant: Tenant,
  partnerId: string
): Promise<RelatedContract[]> {
  const rows = (await listContracts(tenant)).filter((c) => c.partnerId === partnerId);
  return Promise.all(rows.map((c) => card(tenant, c, null)));
}

/** The contracts of this organisation that have an item of the material (none for another organisation's). */
export async function listContractsOfMaterial(
  tenant: Tenant,
  materialId: string
): Promise<RelatedContract[]> {
  const rows = (await listContracts(tenant)).filter((c) =>
    c.materials.some((m) => m.id === materialId)
  );
  return Promise.all(rows.map((c) => card(tenant, c, materialId)));
}
