import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems, updateContract } from './contracts.server';
import { getContractOverview } from './overview.server';
import { PENALTY_RECALCULATED, readContractPenalties } from './penalty-engine.server';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { createAnalysis } from '../quality/analysis.server';
import { listSnapshots } from '../snapshots/snapshots.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { getMetalReports } from '../valuation/report.server';
import { processRun, startRun } from '../valuation/runs.server';
import { add, amount, sub, toDecimalString } from '../units/decimal';

/** As 0.20 % free, 3.00 per 0.10 % pro rata; Hg 10 ppm free, 1.00 per 4 ppm (whole steps); per dmt. */
const as = {
  elements: 'As',
  unit: 'pct',
  freeLimit: '0.20',
  step: '0.10',
  ratePerStep: '3.00',
  rateBasis: 'dmt',
  rejectionLimit: '0.50',
  proRata: true,
};
const hg = {
  elements: 'Hg',
  unit: 'ppm',
  freeLimit: '10',
  step: '4',
  ratePerStep: '1.00',
  rateBasis: 'dmt',
  proRata: false,
};

const contract = (penalties: unknown[]) => ({
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-12-31',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  penalties,
  items: [
    {
      materialId: 'mat_m0001',
      quantity: '5000',
      unit: 'mt',
      quality: [
        { element: 'H2O', percentage: '20', basis: 'NWW' },
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'Co', percentage: '4', basis: 'NDW' },
      ],
      pricing: [
        {
          metalReferenceId: NICKEL_REF,
          payablePct: '70',
          qpRule: 'fixed_month',
          qpMonth: '2019-01',
        },
        {
          metalReferenceId: COBALT_REF,
          payablePct: '46',
          qpRule: 'fixed_month',
          qpMonth: '2019-01',
        },
      ],
    },
  ],
});

const analysis = (lotId: string, stageId: string, assays: Record<string, string>) => ({
  lotId,
  stageId,
  analysisDate: '2018-12-20',
  elements: Object.entries(assays).map(([element, percentage]) => ({
    element,
    percentage,
    basis: 'NDW',
  })),
});

describe('penalty engine on contracts, lots, snapshots and valuation runs', () => {
  let db: TestDb;
  let tenant: Tenant;
  let contractId: string;
  let callOffId: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    contractId = await createContract(tenant, contract([as, hg]), '2018-11-18');
    const [item] = await listContractItems(tenant, contractId);
    callOffId = await createCallOff(
      tenant,
      { contractId, itemId: item?.id, quantity: '5000', unit: 'mt', callOffDate: '2018-11-20' },
      '2018-11-20'
    );
  });
  afterEach(async () => {
    await db.close();
  });

  /** A delivery with one lot of 5,000 dmt (NWW 6,250 t at 20 % moisture). */
  const lotOf5000Dmt = async (): Promise<string> => {
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2018-12-15' },
      '2018-12-15'
    );
    return createLot(
      tenant,
      {
        deliveryId,
        nww: '6250000',
        h2oPct: '20',
        deliveryDate: '2018-12-15',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [{ element: 'Ni', percentage: '40' }],
      },
      '2018-12-15'
    );
  };

  const recalculations = () =>
    db.query<{ details: { trigger: string; before: unknown; after: unknown } }>(
      `SELECT details FROM audit_log WHERE organisation_id = 'org_hedgile' AND action = $1
         AND object_id = $2 ORDER BY seq`,
      [PENALTY_RECALCULATED, contractId]
    );

  it('AC3 the contract shows the amount per element and in total: 4.60 × 5,000 dmt = US$23,000.00', async () => {
    const lotId = await lotOf5000Dmt();
    await createAnalysis(
      tenant,
      analysis(lotId, 'qs_pa', { Ni: '40', As: '0.32', Hg: '0.0014' }),
      '2018-12-20'
    );
    const p = (await getContractOverview(tenant, contractId))?.penalties;
    const lot = p?.sources[0];
    expect(lot?.dmt).toBe('5000');
    expect(lot?.provisional.perDmt).toBe('4.60');
    expect(lot?.provisional.lines.map((l) => [l.elements, l.perUnit, l.amount])).toEqual([
      ['As', '3.60', '18000.00'],
      ['Hg', '1.00', '5000.00'],
    ]);
    expect(lot?.provisional.amount).toBe('23000.00');
    expect(p?.totals.provisional).toBe('23000.00');
    // the same figures through the server read the snapshots and valuation runs use
    const [read] = await readContractPenalties(tenant, [contractId]);
    expect(read?.sources[0]?.provisional).toEqual(lot?.provisional);
  });

  it("AC4 provisional (PA analysis, or a lot-less delivery's declared assays and DMT) and final (FA) side by side", async () => {
    const lotId = await lotOf5000Dmt();
    await createAnalysis(
      tenant,
      analysis(lotId, 'qs_pa', { As: '0.32', Hg: '0.0014' }),
      '2018-12-20'
    );
    let lot = (await getContractOverview(tenant, contractId))?.penalties?.sources[0];
    expect(lot?.provisional.amount).toBe('23000.00');
    expect(lot?.final.status).toBe('no_analysis');
    expect(lot?.applied).toBe('provisional');

    await createAnalysis(
      tenant,
      analysis(lotId, 'qs_fa', { As: '0.25', Hg: '0.0014' }),
      '2019-01-20'
    );
    lot = (await getContractOverview(tenant, contractId))?.penalties?.sources[0];
    expect([lot?.provisional.amount, lot?.final.amount]).toEqual(['23000.00', '12500.00']);
    expect(lot?.final.perDmt).toBe('2.50');
    expect(lot?.applied).toBe('final');

    // a delivery without lots: its declared assays and DMT (1,000 WMT at 20 % = 800 dmt × 4.60)
    await createDelivery(
      tenant,
      {
        callOffId,
        deliveryDate: '2019-02-01',
        declaredQuantity: '1000',
        declaredUnit: 'mt',
        declaredSource: 'bill_of_lading',
        declaredH2oPct: '20',
        declaredAssays: [
          { element: 'Ni', percentage: '40' },
          { element: 'As', percentage: '0.32' },
          { element: 'Hg', percentage: '0.0014' },
        ],
      },
      '2019-02-01'
    );
    const p = (await getContractOverview(tenant, contractId))?.penalties;
    const declared = p?.sources.find((s) => s.kind === 'delivery');
    expect(declared).toMatchObject({ dmt: '800', applied: 'provisional' });
    expect(declared?.provisional.amount).toBe('3680.00');
    expect(declared?.final.status).toBe('no_analysis');
    expect(p?.totals).toEqual({ provisional: '26680.00', final: null, applied: '16180.00' });
    const [read] = await readContractPenalties(tenant, [contractId]);
    expect(read?.totals).toEqual(p?.totals);
  });

  it('AC5 a missing assay is null and not calculable; every recalculation is in the audit trail with before and after', async () => {
    const lotId = await lotOf5000Dmt();
    await createAnalysis(tenant, analysis(lotId, 'qs_pa', { As: '0.32' }), '2018-12-20');
    const lot = (await getContractOverview(tenant, contractId))?.penalties?.sources[0];
    expect(lot?.provisional.status).toBe('not_calculable');
    expect(lot?.provisional.lines[1]).toMatchObject({
      elements: 'Hg',
      assay: null,
      amount: null,
      notCalculable: 'missing_assay',
    });
    expect(lot?.provisional.amount).toBeNull();

    // contract created, lot received, PA analysed: three recalculations
    let rows = await recalculations();
    expect(rows.map((r) => r.details.trigger)).toEqual([
      expect.stringContaining('Contracting'),
      expect.stringContaining('Goods receipt'),
      expect.stringContaining('Quality update'),
    ]);
    expect(rows[2]?.details.after).toMatchObject({
      sources: [{ number: expect.any(String), provisional: null, applied: 'provisional' }],
    });

    // a schedule change on the contract is recalculated too (Hg made free up to 20 ppm, As rate 4.00)
    await updateContract(tenant, contractId, contract([{ ...as, ratePerStep: '4.00' }, hg]));
    rows = await recalculations();
    const last = rows[rows.length - 1]?.details;
    expect(last?.trigger).toBe('contract saved');
    expect(last?.before).toMatchObject({ sources: [{ appliedAmount: '18000.00' }] });
    expect(last?.after).toMatchObject({ sources: [{ appliedAmount: '24000.00' }] });
    // saving again without a change writes no new row
    await updateContract(tenant, contractId, contract([{ ...as, ratePerStep: '4.00' }, hg]));
    expect(await recalculations()).toHaveLength(rows.length);
  });

  it('AC6 snapshots and the valuation run deduct the provisional penalty until a final analysis exists, then the final one', async () => {
    const lotId = await lotOf5000Dmt();
    await createAnalysis(
      tenant,
      analysis(lotId, 'qs_pa', { As: '0.32', Hg: '0.0014' }),
      '2018-12-20'
    );
    const latest = async () => {
      const all = await listSnapshots(tenant, contractId);
      return all[all.length - 1];
    };
    const provisional = await latest();
    expect(provisional?.inputs.penalties).toBe('23000.00');

    const before = await processRun(tenant, (await startRun(tenant, { runDate: '2019-01-31' })).id);
    expect(before.status).toBe('done');
    const first = (await getMetalReports(tenant, before.id))?.contractValues;
    expect(first?.[0]?.sources[0]).toMatchObject({ stage: 'provisional', penaltyUsd: '23000.00' });
    expect(first?.[0]?.penaltyUsd).toBe('23000.00');
    const net = (c: { grossUsd: string; penaltyUsd: string }) =>
      toDecimalString(sub(amount(c.grossUsd), amount(c.penaltyUsd)), 2);
    expect(first?.[0]?.netUsd).toBe(first?.[0] ? net(first[0]) : '');
    expect(first?.[0]?.sources[0]?.netUsd).toBe(
      toDecimalString(sub(amount(first?.[0]?.sources[0]?.grossUsd ?? '0'), amount('23000')), 2)
    );

    // the final analysis, posted after that run date
    await createAnalysis(
      tenant,
      analysis(lotId, 'qs_fa', { As: '0.25', Hg: '0.0014' }),
      '2019-02-20'
    );
    const final = await latest();
    expect(final?.inputs.penalties).toBe('12500.00');
    // the contract has no charges or costs: its non-metal value is exactly minus the penalty
    expect([provisional?.nonMetalValue, final?.nonMetalValue]).toEqual(['-23000.00', '-12500.00']);

    const after = await processRun(tenant, (await startRun(tenant, { runDate: '2019-03-31' })).id);
    const second = (await getMetalReports(tenant, after.id))?.contractValues;
    expect(second?.[0]?.sources[0]).toMatchObject({
      stage: 'final',
      penaltyUsd: '12500.00',
      provisionalAmount: '23000.00',
      finalAmount: '12500.00',
    });
    // the earlier run keeps its own snapshot: still provisional
    const again = (await getMetalReports(tenant, before.id))?.contractValues;
    expect(again?.[0]?.sources[0]?.stage).toBe('provisional');
    // a run before the final analysis was posted (re-run on the old date) still uses provisional
    const old = await processRun(tenant, (await startRun(tenant, { runDate: '2019-01-31' })).id);
    expect((await getMetalReports(tenant, old.id))?.contractValues[0]?.penaltyUsd).toBe('23000.00');
    // the gross value is what the Metal Report lines are worth: the penalty only comes off the net
    const gross = second?.[0]?.grossUsd ?? '0';
    expect(second?.[0]?.netUsd).toBe(toDecimalString(add(amount(gross), amount('-12500')), 2));
  });
});
