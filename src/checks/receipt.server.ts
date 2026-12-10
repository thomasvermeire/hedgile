import { getContract, listContractItems } from '../contracts/contracts.server.js';
import { finalLines } from '../contracts/contracts.js';
import { getCallOff, getDelivery, getDeliveryTotals } from '../deliveries/deliveries.server.js';
import { getParameter } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { amount, div, mul, roundQuantity, toDecimalString, type Amount } from '../units/decimal.js';
import { convert } from '../units/units.js';
import { deviationText, exceeds, toleranceAmount } from './deviation.js';
import { metalSymbols } from './metals.server.js';
import { ruleExplanation, type ReceiptCheck, type ReceiptLine } from './receipt.js';

const exact = (a: Amount): string => {
  const text = toDecimalString(roundQuantity(a), 5);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};

/** The threshold of the receipt check in %, read at the moment of use. */
export function receiptThreshold(tenant: Tenant): Promise<number> {
  return getParameter(tenant, 'receipt_deviation_threshold_pct');
}

/**
 * A goods receipt (a delivery) against the contract: the received product (NWW of the lots) with
 * the call-off's quantity, and each priced metal's received kg with the metal quantity of its
 * pricing condition (pro rata when the call-off is part of the item). A line is flagged when its
 * deviation is strictly more than the threshold. Reads only; null when the delivery is not this
 * organisation's. `thresholdPct` overrides the parameter (previews, tests).
 */
export async function checkReceipt(
  tenant: Tenant,
  deliveryId: string,
  options: { thresholdPct?: number } = {}
): Promise<ReceiptCheck | null> {
  const delivery = await getDelivery(tenant, deliveryId);
  if (!delivery) return null;
  const [callOff, contract, totals, thresholdPct, symbols] = await Promise.all([
    getCallOff(tenant, delivery.callOffId),
    getContract(tenant, delivery.contractId),
    getDeliveryTotals(tenant, deliveryId),
    options.thresholdPct === undefined ? receiptThreshold(tenant) : options.thresholdPct,
    metalSymbols(tenant),
  ]);
  if (!callOff || !contract) return null;
  const item = (await listContractItems(tenant, contract.id)).find((i) => i.id === callOff.itemId);
  const tolerance = toleranceAmount(thresholdPct);

  const line = (key: string, label: string, expected: Amount, received: Amount): ReceiptLine => {
    const flagged = exceeds(expected, received, tolerance);
    const base: ReceiptLine = {
      key,
      label,
      expectedKg: exact(expected),
      receivedKg: exact(received),
      deviationPct: deviationText(expected, received),
      flagged,
      explanation: null,
      explanationSource: null,
    };
    return flagged
      ? { ...base, explanation: ruleExplanation(base, thresholdPct), explanationSource: 'rules' }
      : base;
  };

  const callOffKg = convert(amount(callOff.quantity), callOff.unit, 'kg');
  const lines: ReceiptLine[] = [
    line('product', item?.materialName ?? 'Product', callOffKg, amount(totals.nwwKg)),
  ];
  if (item) {
    const share = div(callOffKg, convert(amount(item.quantity), item.unit, 'kg'));
    for (const condition of finalLines(item.pricing)) {
      const symbol = symbols.get(condition.metal);
      if (!symbol) continue;
      const expected = mul(convert(amount(condition.quantity), condition.unit, 'kg'), share);
      const received = amount(totals.elements.find((e) => e.element === symbol)?.kg ?? '0');
      lines.push(line(`metal:${symbol}`, condition.metal, expected, received));
    }
  }
  return {
    deliveryId,
    deliveryNumber: delivery.number,
    contractId: contract.id,
    thresholdPct,
    lines,
    flagged: lines.filter((l) => l.flagged).length,
  };
}
