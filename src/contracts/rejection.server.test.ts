import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, listContractItems } from './contracts.server';
import { getContractOverview } from './overview.server';
import { PENALTY_RECALCULATED, readContractPenalties } from './penalty-engine.server';
import {
  getLotPenalty,
  recordRejectionDecision,
  REJECTION_DECIDED,
  RejectionInputError,
} from './rejection.server';
import { createCallOff, createDelivery, createLot, getLot } from '../deliveries/deliveries.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { createAnalysis } from '../quality/analysis.server';
import { listSnapshots } from '../snapshots/snapshots.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { getMetalReports } from '../valuation/report.server';
import { getRunLines, processRun, startRun } from '../valuation/runs.server';

/** As 0.20 % free, 3.00 per 0.10 % pro rata, rejection above 0.50 %; per dmt. */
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

const contract = {
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2018-11-18',
  endDate: '2019-12-31',
  currency: 'USD',
  deliveryDate: '2018-12-15',
  penalties: [as],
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
};

describe('rejection-limit warning and the buyer decision (server)', () => {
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
      { contractId, itemId: item?.id, quantity: '5000', unit: 'mt', callOffDate: '2018-11-20' },
      '2018-11-20'
    );
  });
  afterEach(async () => {
    await db.close();
  });

  /** A delivery with one lot of 1,000 dmt (NWW 1,250 t at 20 % moisture) and its PA analysis. */
  const lotWithPa = async (asPct: string): Promise<string> => {
    const deliveryId = await createDelivery(
      tenant,
      { callOffId, deliveryDate: '2018-12-15' },
      '2018-12-15'
    );
    const lotId = await createLot(
      tenant,
      {
        deliveryId,
        nww: '1250000',
        h2oPct: '20',
        deliveryDate: '2018-12-15',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [
          { element: 'Ni', percentage: '40' },
          { element: 'Co', percentage: '4' },
        ],
      },
      '2018-12-15'
    );
    await createAnalysis(
      tenant,
      {
        lotId,
        stageId: 'qs_pa',
        analysisDate: '2018-12-20',
        elements: [
          { element: 'Ni', percentage: '40', basis: 'NDW' },
          { element: 'As', percentage: asPct, basis: 'NDW' },
        ],
      },
      '2018-12-20'
    );
    return lotId;
  };

  const decisions = () =>
    db.query<{ user_id: string; details: Record<string, unknown> }>(
      `SELECT user_id, details FROM audit_log WHERE organisation_id = 'org_hedgile' AND action = $1
        ORDER BY seq`,
      [REJECTION_DECIDED]
    );

  it('AC1 an assay above the rejection limit shows a rejection warning on the lot and on the contract', async () => {
    const above = await lotWithPa('0.8');
    const below = await lotWithPa('0.3');
    const onLot = await getLotPenalty(tenant, above);
    expect(onLot?.source.rejectionWarning).toMatchObject({
      stage: 'provisional',
      stageCode: 'PA',
      lines: [{ elements: 'As', assay: '0.8', rejectionLimit: '0.5' }],
    });
    expect((await getLotPenalty(tenant, below))?.source.rejectionWarning).toBeNull();
    const p = (await getContractOverview(tenant, contractId))?.penalties;
    expect(p?.openRejections).toBe(1);
    expect(p?.sources.find((s) => s.id === above)?.rejectionWarning?.lines).toHaveLength(1);
    // a delivery without lots (declared assays): the warning only, no decision on it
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
          { element: 'As', percentage: '0.9' },
        ],
      },
      '2019-02-01'
    );
    const [read] = await readContractPenalties(tenant, [contractId]);
    const declared = read?.sources.find((s) => s.kind === 'delivery');
    expect(declared?.rejectionWarning?.lines[0]?.assay).toBe('0.9');
    expect(declared?.decision).toBeNull();
    expect(read?.openRejections).toBe(2);
  });

  it("AC2 the user records 'reject' or 'accept with extended penalty' with user, date and note; it is in the audit trail", async () => {
    const lotId = await lotWithPa('0.8');
    await recordRejectionDecision(tenant, lotId, {
      decision: 'accept',
      extraCosts: '2500',
      note: 'Smelter takes it, extra handling',
      postingDate: '2019-01-10',
    });
    const lot = await getLot(tenant, lotId);
    expect(lot?.rejection).toMatchObject({
      decision: 'accept',
      extraCosts: '2500.00',
      currency: 'USD',
      note: 'Smelter takes it, extra handling',
      decidedBy: tenant.userId,
      postingDate: '2019-01-10',
    });
    expect(lot?.rejection?.decidedByName).toBeTruthy();
    let rows = await decisions();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.user_id).toBe(tenant.userId);
    expect(rows[0]?.details).toMatchObject({
      contractId,
      decision: 'accept',
      extraCosts: '2500',
      note: 'Smelter takes it, extra handling',
      postingDate: '2019-01-10',
      previous: null,
      warning: { stage: 'provisional', lines: [{ elements: 'As' }] },
    });

    // changing it to reject replaces the decision; the audit trail keeps the previous one
    await recordRejectionDecision(tenant, lotId, { decision: 'reject', postingDate: '2019-01-12' });
    expect((await getLot(tenant, lotId))?.rejection).toMatchObject({
      decision: 'reject',
      extraCosts: null,
      note: null,
      postingDate: '2019-01-12',
    });
    rows = await decisions();
    expect(rows[1]?.details).toMatchObject({
      decision: 'reject',
      previous: { decision: 'accept', extraCosts: '2500.00' },
    });
    // the recalculation it causes is audited too
    const recalculated = await db.query<{ details: { trigger: string } }>(
      `SELECT details FROM audit_log WHERE organisation_id = 'org_hedgile' AND action = $1 ORDER BY seq`,
      [PENALTY_RECALCULATED]
    );
    expect(recalculated[recalculated.length - 1]?.details.trigger).toContain('rejected');

    // nothing to decide below the limit; extra costs only with accept
    const fine = await lotWithPa('0.3');
    await expect(
      recordRejectionDecision(tenant, fine, { decision: 'reject', postingDate: '2019-01-12' })
    ).rejects.toBeInstanceOf(RejectionInputError);
    await expect(
      recordRejectionDecision(tenant, lotId, {
        decision: 'reject',
        extraCosts: '10',
        postingDate: '2019-01-12',
      })
    ).rejects.toThrow();
  });

  it("AC3 with 'accept' the penalty continues above the limit plus extra costs; with 'reject' the lot leaves penalty totals, snapshots and valuation runs", async () => {
    const kept = await lotWithPa('0.3'); // 1 step x 3.00 x 1,000 dmt = 3,000.00
    const decided = await lotWithPa('0.8'); // 6 steps x 3.00 x 1,000 dmt = 18,000.00 (above 0.5 %)
    const latest = async () => {
      const all = await listSnapshots(tenant, contractId);
      return all[all.length - 1];
    };
    expect((await latest())?.inputs.penalties).toBe('21000.00');

    // accept with extended penalty: the same rate above the limit, plus documented extra costs
    await recordRejectionDecision(tenant, decided, {
      decision: 'accept',
      extraCosts: '1500',
      postingDate: '2019-01-10',
    });
    let [p] = await readContractPenalties(tenant, [contractId]);
    expect(p?.sources.find((s) => s.id === decided)).toMatchObject({
      rejected: false,
      appliedAmount: '19500.00',
    });
    expect(p?.totals.applied).toBe('22500.00');
    expect((await latest())?.inputs.penalties).toBe('22500.00');
    const before = await processRun(tenant, (await startRun(tenant, { runDate: '2019-01-31' })).id);
    expect(before.status).toBe('done');
    const lotsIn = async (runId: string) =>
      new Set((await getRunLines(tenant, runId)).map((l) => l.lotId));
    expect(await lotsIn(before.id)).toContain(decided);

    // reject: the lot is marked rejected and leaves the penalty totals, the value and later runs
    const valueBefore = await latest();
    await recordRejectionDecision(tenant, decided, {
      decision: 'reject',
      note: 'Above the limit, returned to the seller',
      postingDate: '2019-02-15',
    });
    expect((await getLot(tenant, decided))?.rejection?.decision).toBe('reject');
    [p] = await readContractPenalties(tenant, [contractId]);
    expect(p?.sources.find((s) => s.id === decided)).toMatchObject({
      rejected: true,
      appliedAmount: '0.00',
    });
    expect(p?.totals).toMatchObject({ provisional: '3000.00', applied: '3000.00' });
    const after = await latest();
    expect(after?.inputs.penalties).toBe('3000.00');
    // the snapshot's quantity is the kept lot alone (1,250 t NWW instead of 2,500 t)
    expect(valueBefore?.inputs.nwwKg).toBe('2500000');
    expect(after?.inputs.nwwKg).toBe('1250000');
    expect(after?.inputs.sources.quantity).toContain('1 rejected lot left out');

    const later = await processRun(tenant, (await startRun(tenant, { runDate: '2019-03-31' })).id);
    expect(later.status).toBe('done');
    expect(await lotsIn(later.id)).not.toContain(decided);
    expect(await lotsIn(later.id)).toContain(kept);
    const values = (await getMetalReports(tenant, later.id))?.contractValues;
    expect(values?.[0]?.sources.map((s) => s.id)).toEqual([kept]);
    expect(values?.[0]?.penaltyUsd).toBe('3000.00');
    // a run dated before the decision still has the lot (decision date counts), and old runs never change
    const old = await processRun(tenant, (await startRun(tenant, { runDate: '2019-01-31' })).id);
    expect(await lotsIn(old.id)).toContain(decided);
    const first = (await getMetalReports(tenant, before.id))?.contractValues;
    expect(first?.[0]?.penaltyUsd).toBe('22500.00');
    expect(await lotsIn(before.id)).toContain(decided);
  });
});
