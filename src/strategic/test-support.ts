/** Helpers shared by the strategic inventory tests (not shipped: only tests import this). */
import { createContract, listContractItems } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF } from '../hedging/test-support';
import { createAnalysis } from '../quality/analysis.server';
import type { Tenant } from '../tenancy/tenant';

export const COMPANY = 'co_hedgile_limited';

export interface LotOptions {
  /** Delivery date; the nickel QP is the month after it, so lots delivered in different months price differently. */
  deliveryDate: string;
  /** Final analysis recorded (quantity final). Default true. */
  finalAnalysis?: boolean;
  nww?: string;
  direction?: 'purchase' | 'sales';
  /** A storage location id, or null for a lot without one. Default: the demo plant's main location. */
  storageLocationId?: string | null;
  /** Price nickel only (default: cobalt on April 2019 as well). */
  nickelOnly?: boolean;
}

/** A contract with one delivery and one lot, priced on nickel (month average, month after delivery). */
export async function makeLot(
  tenant: Tenant,
  options: LotOptions
): Promise<{ contractId: string; lotId: string; deliveryId: string }> {
  const direction = options.direction ?? 'purchase';
  const pricing = [
    {
      metalReferenceId: NICKEL_REF,
      payablePct: '75',
      qpRule: 'month_average',
      qpOffset: 1,
    },
    ...(options.nickelOnly
      ? []
      : [
          {
            metalReferenceId: COBALT_REF,
            payablePct: '65',
            qpRule: 'fixed_month',
            qpMonth: '2019-04',
          },
        ]),
  ];
  const contractId = await createContract(
    tenant,
    sampleContract({
      direction,
      partnerId: direction === 'purchase' ? 'bp_glencore' : 'bp_traxys_fe',
      startDate: '2018-10-01',
      endDate: '2019-12-31',
      deliveryDate: options.deliveryDate,
      items: [{ materialId: 'mat_m0001', quantity: '600000', unit: 'kg', pricing }],
    }),
    '2018-10-01'
  );
  const [item] = await listContractItems(tenant, contractId);
  const callOffId = await createCallOff(
    tenant,
    { contractId, itemId: item?.id, quantity: '600000', unit: 'kg', callOffDate: '2018-10-02' },
    '2018-10-02'
  );
  const deliveryId = await createDelivery(
    tenant,
    { callOffId, deliveryDate: options.deliveryDate },
    '2018-10-02'
  );
  const lotId = await createLot(
    tenant,
    {
      deliveryId,
      nww: options.nww ?? '300000',
      h2oPct: '46',
      deliveryDate: options.deliveryDate,
      ...(options.storageLocationId === null
        ? {}
        : { storageLocationId: options.storageLocationId ?? 'sloc_hedgile_hk_main' }),
      elements: [
        { element: 'Ni', percentage: '40' },
        { element: 'Co', percentage: '4' },
      ],
    },
    '2018-10-02'
  );
  if (options.finalAnalysis ?? true) {
    await createAnalysis(
      tenant,
      {
        lotId,
        stageId: 'qs_fa',
        analysisDate: options.deliveryDate,
        elements: [
          { element: 'Ni', percentage: '40', basis: 'NDW' },
          { element: 'Co', percentage: '4', basis: 'NDW' },
        ],
      },
      options.deliveryDate
    );
  }
  return { contractId, lotId, deliveryId };
}
