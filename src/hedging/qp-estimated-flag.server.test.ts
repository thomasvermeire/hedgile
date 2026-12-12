import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createContract,
  listContractItems,
  recordContractEvent,
} from '../contracts/contracts.server';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { syncHedgingLines } from './contract-sync.server';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { pricingSections, qpChip } from './line-tabs';
import { hedgingTotals, isActive, type MetalPricingLine } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

/**
 * Bug 6b1cfcfb: PC000001 (Glencore, P118317) with no holding and title date showed both Nickel lines as
 * "QP confirmed" (qp_estimated false). Contract as confirmed from the specimen: 355 mt contained Ni,
 * delivery 2018-12-15, expected delivery month 2018-12, Ni final = M+1 of the title certificate month, Ni
 * and Co provisional = first 10 business days of that month, Co final fixed at April 2019. The delivery has
 * been received in one lot that holds all the metal (NDW 887,500 kg at 40 % Ni, 4 % Co): its delivery date
 * was taken as a CONFIRMED date for the title-transfer QP, so the Ni line lost its estimate.
 */
const holdingTitle = { qpEvent: 'holding_title_certificate' };
const contract = {
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-04-30',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  expectedDeliveryMonth: '2018-12',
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
          ...holdingTitle,
        },
        {
          kind: 'provisional',
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 0,
          ...holdingTitle,
        },
        {
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'fixed_month',
          qpMonth: '2019-04',
        },
        {
          kind: 'provisional',
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'first_n_business_days',
          qpN: 10,
          qpOffset: 0,
          ...holdingTitle,
        },
      ],
    },
  ],
};

describe('event-dependent QPs stay estimated until the event date is confirmed', () => {
  let db: TestDb;
  let tenant: Tenant;
  let id: string;

  async function receiveAll(): Promise<void> {
    const [item] = await listContractItems(tenant, id);
    const callOffId = await createCallOff(
      tenant,
      {
        contractId: id,
        itemId: item?.id,
        quantity: '1643518.52',
        unit: 'kg',
        callOffDate: '2018-12-01',
      },
      '2018-12-01'
    );
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2018-12-15' },
      '2018-12-20'
    );
    await createLot(
      tenant,
      {
        deliveryId,
        nww: '1643518.52',
        h2oPct: '46',
        ndw: '887500',
        deliveryDate: '2018-12-15',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [
          { element: 'Ni', percentage: '40' },
          { element: 'Co', percentage: '4' },
        ],
      },
      '2018-12-20'
    );
  }

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    id = await createContract(tenant, contract, '2018-11-18');
    await receiveAll();
  });
  afterEach(async () => {
    await db.close();
  });

  const line = async (metal: string, kind: 'final' | 'provisional') =>
    (await listMetalPricingLines(tenant, { contractId: id, kind })).find(
      (l) => l.metal === metal
    ) as MetalPricingLine;
  const active = async (pricingLineId: string) =>
    (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive);

  it('AC1 an event-dependent line with no confirmed event date is estimated, for every metal and both kinds', async () => {
    const all = await listMetalPricingLines(tenant, { contractId: id });
    const eventLines = all.filter((l) => l.qpEvent !== null);
    expect(eventLines.map((l) => `${l.metal}:${l.kind}`).sort()).toEqual([
      'Cobalt:provisional',
      'Nickel:final',
      'Nickel:provisional',
    ]);
    for (const l of eventLines) expect(l.qpEstimated, `${l.metal} ${l.kind}`).toBe(true);
    // The lot's own lines follow the estimate too: none is Fixed.
    const ni = await line('Nickel', 'final');
    expect((await active(ni.id)).every((h) => h.lotId !== null && h.status !== 'KNOWN')).toBe(true);
  });

  it('AC2 PC000001 Nickel provisional: QP 2018-12, 2018-12-03 to 2018-12-14, 355,000 kg, a price, no hedging lines', async () => {
    const ni = await line('Nickel', 'provisional');
    expect(ni).toMatchObject({
      qpMonth: '2018-12',
      qpStart: '2018-12-03',
      qpEnd: '2018-12-14',
      quantityKg: '355000.00000',
      qpEstimated: true,
      hedgingLineCount: 0,
    });
    expect(ni.price).not.toBeNull();
    expect(await hedgingLinesFor(tenant, ni.id)).toEqual([]);
  });

  it('AC3 PC000001 Nickel final: QP 2019-01 full month, 355,000 kg, a price, 22 Not Yet Fixed lines adding up to 355,000 kg', async () => {
    const ni = await line('Nickel', 'final');
    expect(ni).toMatchObject({
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      quantityKg: '355000.00000',
      qpEstimated: true,
      hedgingLineCount: 22,
    });
    expect(ni.price).not.toBeNull();
    const rows = await active(ni.id);
    // One line per LME Nickel Cash quote day of January 2019.
    expect(new Set(rows.map((r) => r.quoteDay)).size).toBe(22);
    expect(rows.every((r) => r.quoteDay.startsWith('2019-01'))).toBe(true);
    expect(hedgingTotals(rows).quantityKg).toBe('355000.00000');
    expect(rows.every((r) => r.status === 'LAST_KNOWN')).toBe(true);
  });

  it('AC4 the Nickel heading says Estimated QP, never QP confirmed', async () => {
    const sections = pricingSections(await listMetalPricingLines(tenant, { contractId: id }));
    const nickel = sections.find((s) => s.metal === 'Nickel');
    expect(nickel?.chip).toBe('Estimated QP');
    expect(sections.map((s) => s.chip)).not.toContain('QP confirmed');
    // A line the engine has not resolved yet (the state seen in production) is not confirmed either.
    const ni = await line('Nickel', 'final');
    const unresolved: MetalPricingLine = {
      ...ni,
      qpEstimated: false,
      qpStart: null,
      qpEnd: null,
      qpMonth: null,
    };
    expect(qpChip([unresolved])).toBe('Estimated QP');
  });

  it('AC5 entering the holding title date confirms and recalculates the event QPs; Cobalt final does not change', async () => {
    const coBefore = await line('Cobalt', 'final');
    const coLinesBefore = (await active(coBefore.id)).map((h) => h.id).sort();
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2019-01-10',
    });
    const niFinal = await line('Nickel', 'final');
    expect(niFinal).toMatchObject({
      qpEstimated: false,
      qpMonth: '2019-02',
      qpStart: '2019-02-01',
      qpEnd: '2019-02-28',
      quantityKg: '355000.00000',
    });
    const rows = await active(niFinal.id);
    expect(rows.every((r) => r.quoteDay.startsWith('2019-02'))).toBe(true);
    expect(hedgingTotals(rows).quantityKg).toBe('355000.00000');
    expect(await line('Nickel', 'provisional')).toMatchObject({
      qpEstimated: false,
      qpMonth: '2019-01',
    });
    expect(await line('Cobalt', 'provisional')).toMatchObject({ qpEstimated: false });
    const sections = pricingSections(await listMetalPricingLines(tenant, { contractId: id }));
    expect(sections.find((s) => s.metal === 'Nickel')?.chip).toBe('QP confirmed');

    const coAfter = await line('Cobalt', 'final');
    expect(coAfter).toMatchObject({
      qpEstimated: false,
      qpMonth: '2019-04',
      qpStart: coBefore.qpStart,
      qpEnd: coBefore.qpEnd,
      quantityKg: coBefore.quantityKg,
    });
    expect((await active(coAfter.id)).map((h) => h.id).sort()).toEqual(coLinesBefore);
  });

  it('AC6 lines stored with the wrong flag are corrected when the lines are regenerated', async () => {
    const niFinal = await line('Nickel', 'final');
    const niProvisional = await line('Nickel', 'provisional');
    // As stored by the faulty version: the final line flagged confirmed with Fixed lines where January
    // prices exist, the provisional line never resolved (blank QP, no quantity, flag false).
    await db.execute(`UPDATE pricing_lines SET qp_estimated = FALSE WHERE id = $1`, [niFinal.id]);
    await db.execute(
      `UPDATE metal_hedging_lines h SET price_status = 'KNOWN'
        WHERE h.pricing_line_id = $1 AND EXISTS (SELECT 1 FROM prices p
          WHERE p.metal_reference_id = $2 AND p.price_date = h.quote_day)`,
      [niFinal.id, NICKEL_REF]
    );
    await db.execute(
      `UPDATE pricing_lines SET qp_estimated = FALSE, qp_start = NULL, qp_end = NULL, quantity_kg = NULL
        WHERE id = $1`,
      [niProvisional.id]
    );
    expect(await line('Nickel', 'final')).toMatchObject({ qpEstimated: false });

    await syncHedgingLines(tenant, id);

    expect(await line('Nickel', 'final')).toMatchObject({
      qpEstimated: true,
      qpMonth: '2019-01',
      quantityKg: '355000.00000',
    });
    const rows = await active(niFinal.id);
    expect(rows.every((r) => r.status === 'LAST_KNOWN')).toBe(true);
    expect(hedgingTotals(rows).quantityKg).toBe('355000.00000');
    expect(await line('Nickel', 'provisional')).toMatchObject({
      qpEstimated: true,
      qpStart: '2018-12-03',
      qpEnd: '2018-12-14',
      quantityKg: '355000.00000',
    });
  });
});
