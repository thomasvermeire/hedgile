import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems } from '../contracts/contracts.server';
import { getContractOverview } from '../contracts/overview.server';
import { hedgingLinesFor, listMetalPricingLines } from '../hedging/hedging.server';
import { isActive } from '../hedging/lines';
import { listHedgingLineRows } from '../hedging/overview.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { getProvenance } from '../provenance/provenance.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { add, amount, toDecimalString } from '../units/decimal';
import {
  createCallOff,
  createDelivery,
  createLot,
  getDelivery,
  getDeliveryOutturn,
  listDeliveries,
  listLots,
  updateDeliveryDeclared,
} from './deliveries.server';

/**
 * Contract as PC000001: 355 mt contained Ni (Co from the typical analysis: 35.5 mt). The Ni QP is the
 * month after the delivery (an event QP: each delivery counts from its own date), Co is fixed (April 2019).
 */
const contract = {
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-12-31',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  items: [
    {
      materialId: 'mat_m0001',
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      quality: [
        { element: 'H2O', percentage: '46', basis: 'NWW' },
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'Co', percentage: '4', basis: 'NDW' },
      ],
      pricing: [
        {
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'month_average',
          qpOffset: 1,
          qpEvent: 'delivery',
        },
        {
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'fixed_month',
          qpMonth: '2019-04',
        },
      ],
    },
  ],
};

/** The PC000001 declaration: 1,826.87200 WMT (B/L), H2O 48 %, Ni 38.7 %, Co 2.5 %. */
const declaration = {
  declaredQuantity: '1826.87200',
  declaredUnit: 'mt',
  declaredSource: 'bill_of_lading',
  declaredH2oPct: '48.00',
  declaredAssays: [
    { element: 'Ni', percentage: '38.70' },
    { element: 'Co', percentage: '2.50' },
  ],
};

describe('declared figures of an inbound delivery', () => {
  let db: TestDb;
  let tenant: Tenant;
  let contractId: string;
  let callOffId: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    contractId = await createContract(tenant, contract, '2018-11-18');
    const [item] = await listContractItems(tenant, contractId);
    callOffId = await createCallOff(
      tenant,
      { contractId, itemId: item?.id, quantity: '355', unit: 'mt', callOffDate: '2018-11-20' },
      '2018-11-20'
    );
  });
  afterEach(async () => {
    await db.close();
  });

  const exposure = async () => {
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const of = async (metal: string) => {
      const line = lines.find((l) => l.metal === metal);
      const active = (await hedgingLinesFor(tenant, line?.id ?? '')).filter(isActive);
      return {
        kg: toDecimalString(
          active.reduce((t, h) => add(t, amount(h.quantityKg)), amount('0')),
          5
        ),
        active,
      };
    };
    return { ni: await of('Nickel'), co: await of('Cobalt') };
  };

  it('AC1 a delivery stores declared wet weight, unit, source, H2O % and assays per element under a quality stage, with no lots', async () => {
    const id = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10', ...declaration },
      '2019-01-20'
    );
    const delivery = await getDelivery(tenant, id);
    expect(delivery?.declared).toMatchObject({
      quantity: '1826.872',
      unit: 'mt',
      source: 'bill_of_lading',
      h2oPct: '48',
      stage: { code: 'PA' },
      nwwKg: '1826872',
      ndwKg: '949973.44',
      wmt: '1826.87200',
      dmt: '949.97344',
    });
    expect(delivery?.declared.assays.map((a) => [a.element, a.percentage, a.kg])).toEqual([
      ['Ni', '38.7', '367639.72128'],
      ['Co', '2.5', '23749.336'],
    ]);
    expect(await listLots(tenant, { deliveryId: id })).toEqual([]);
    // Every figure has provenance, the calculated ones with their formula.
    const ndw = await getProvenance(tenant, 'delivery', id, 'declared:ndwKg');
    expect(ndw?.latest).toMatchObject({
      value: '949973.44000',
      formula: 'WMT × (100 − H2O %) / 100',
    });
    expect((await getProvenance(tenant, 'delivery', id, 'declared:kg:Co'))?.latest.value).toBe(
      '23749.33600'
    );
  });

  it('AC1 an unknown declared value is null, not 0, on the delivery and in the contract overview', async () => {
    const plain = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10' },
      '2019-01-20'
    );
    const weightOnly = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-11', declaredQuantity: '1000', declaredUnit: 'mt' },
      '2019-01-20'
    );
    const all = await listDeliveries(tenant, { contractId });
    const byId = new Map(all.map((d) => [d.id, d.declared]));
    expect(byId.get(plain)).toEqual({
      quantity: null,
      unit: null,
      source: null,
      h2oPct: null,
      stage: null,
      nwwKg: null,
      ndwKg: null,
      wmt: null,
      dmt: null,
      assays: [],
    });
    expect(byId.get(weightOnly)).toMatchObject({
      quantity: '1000',
      nwwKg: '1000000',
      h2oPct: null,
      ndwKg: null,
      dmt: null,
      source: null,
    });
    const overview = await getContractOverview(tenant, contractId);
    expect(overview?.deliveries.find((d) => d.id === plain)?.declared.quantity).toBeNull();
  });

  it('AC1 the declared figures can be replaced later; clearing one makes it null again', async () => {
    const id = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10' },
      '2019-01-20'
    );
    await updateDeliveryDeclared(tenant, id, declaration, '2019-01-21');
    expect((await getDelivery(tenant, id))?.declared.dmt).toBe('949.97344');
    await updateDeliveryDeclared(
      tenant,
      id,
      {
        ...declaration,
        declaredH2oPct: null,
        declaredAssays: [{ element: 'Ni', percentage: '38.70' }],
      },
      '2019-01-21'
    );
    const after = (await getDelivery(tenant, id))?.declared;
    expect(after).toMatchObject({ h2oPct: null, ndwKg: null, dmt: null, stage: { code: 'PA' } });
    expect(after?.assays).toEqual([
      { element: 'Ni', percentage: '38.7', kg: null, quantity: null, unit: 'mt' },
    ]);
  });

  it('AC3 a delivery without lots counts in exposure and hedging with its declared contained metal, on its own date', async () => {
    const before = await exposure();
    expect(before.ni.kg).toBe('355000.00000');
    expect(before.co.kg).toBe('35500.00000');

    const id = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10', ...declaration },
      '2019-01-20'
    );
    const after = await exposure();
    // Ni: the declared 367,639.72128 kg is more than the contract's 355 mt, so it sets the total.
    expect(after.ni.kg).toBe('367639.72128');
    // Its QP is the month after the delivery's own date (Feb -> March 2019), with no lot on the lines.
    expect(after.ni.active.every((l) => l.quoteDay.startsWith('2019-03') && l.lotId === null)).toBe(
      true
    );
    // Co: the declared 23,749.336 kg is part of the contract's 35,500 kg (fixed QP: one set of lines).
    expect(after.co.kg).toBe('35500.00000');
    // The exposure rows of Process > Hedging follow.
    const rows = await listHedgingLineRows(tenant, { contractId });
    expect(rows.exposure.find((e) => e.metal === 'Nickel')?.expectedKg).toBe('367639.72128');
    // Hedging line provenance names the declared delivery.
    const line = after.ni.active[0];
    const prov = await getProvenance(tenant, 'metal_hedging_line', line?.id ?? '', 'quantity');
    expect(prov?.latest.inputs).toContainEqual({
      name: 'delivery (declared, no lots yet)',
      value: id,
    });
  });

  it('AC3 once lots exist, the lots replace the declared contained metal', async () => {
    const id = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10', ...declaration },
      '2019-01-20'
    );
    const lotId = await createLot(
      tenant,
      {
        deliveryId: id,
        nww: '1800000',
        h2oPct: '47',
        deliveryDate: '2019-02-10',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [
          { element: 'Ni', percentage: '39' },
          { element: 'Co', percentage: '2.4' },
        ],
      },
      '2019-02-12'
    );
    const after = await exposure();
    // Lot Ni = 1,800,000 x 0.53 x 0.39 = 372,060 kg: the lot, not the declaration, drives the total.
    expect(after.ni.kg).toBe('372060.00000');
    expect(after.ni.active.every((l) => l.lotId === lotId)).toBe(true);
    // Co: the lot's 22,896 kg replaces the declared 23,749.336; the contract total stays 35,500.
    expect(after.co.kg).toBe('35500.00000');
    expect(
      toDecimalString(
        after.co.active
          .filter((l) => l.lotId === lotId)
          .reduce((t, h) => add(t, amount(h.quantityKg)), amount('0')),
        5
      )
    ).toBe('22896.00000');
  });

  it('AC4 once lots exist the delivery shows declared vs the sum of its lots (WMT, DMT, each element, absolute and %), and no placeholder lot is ever created', async () => {
    const id = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2019-02-10', ...declaration },
      '2019-01-20'
    );
    let delivery = await getDelivery(tenant, id);
    if (!delivery) throw new Error('no delivery');
    // Declared only: no lot was made for it, and there is nothing to compare yet.
    expect(await listLots(tenant, { deliveryId: id })).toEqual([]);
    expect((await getDeliveryOutturn(tenant, delivery)).outturn).toBeNull();
    await updateDeliveryDeclared(tenant, id, declaration, '2019-01-21');
    expect(await listLots(tenant, { deliveryId: id })).toEqual([]);

    for (const nww of ['900000', '900000']) {
      await createLot(
        tenant,
        {
          deliveryId: id,
          nww,
          h2oPct: '47',
          deliveryDate: '2019-02-10',
          storageLocationId: 'sloc_hedgile_hk_main',
          elements: [
            { element: 'Ni', percentage: '39' },
            { element: 'Co', percentage: '2.4' },
          ],
        },
        '2019-02-12'
      );
    }
    delivery = await getDelivery(tenant, id);
    if (!delivery) throw new Error('no delivery');
    const { outturn, totals } = await getDeliveryOutturn(tenant, delivery);
    expect(totals.lots).toBe(2);
    expect(
      outturn?.map((r) => [r.label, r.unit, r.declared, r.lots, r.difference, r.differencePct])
    ).toEqual([
      ['WMT', 'mt', '1826.87200', '1800.00000', '-26.87200', '-1.47093'],
      ['DMT', 'mt', '949.97344', '954.00000', '4.02656', '0.42386'],
      ['Ni', 'mt', '367.63972', '372.06000', '4.42028', '1.20234'],
      ['Co', 'lb', '52358.32336', '50477.03951', '-1881.28385', '-3.59309'],
    ]);
    expect(await listLots(tenant, { deliveryId: id })).toHaveLength(2);
  });
});
