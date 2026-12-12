import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listContractChanges } from '../contracts/changes.server';
import { createContract, recordContractEvent, updateContract } from '../contracts/contracts.server';
import { getContractOverview } from '../contracts/overview.server';
import { listContractItems } from '../contracts/contracts.server';
import {
  createCallOff,
  createDelivery,
  createLot,
  updateLot,
} from '../deliveries/deliveries.server';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { listHedgingLineRows } from './overview.server';
import { hedgingTotals, isActive } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable, tenantFor } from './test-support';

/**
 * What happens AFTER the lines exist, when the actual delivery or title transfer date is entered or
 * changed. Contract as in estimated-qp.server.test.ts: Ni final = M+1 of the title certificate month
 * (estimated from the delivery of 2018-12-15 until the date is recorded), Co final = April 2019 (fixed).
 * The seed prices stop at 2018-12-31, so Jan / Feb 2019 have no published price on `seedOnly`.
 */
const holdingTitle = { qpEvent: 'holding_title_certificate' };
const pricing = [
  {
    metalReferenceId: NICKEL_REF,
    payablePct: '70',
    qpRule: 'month_average',
    qpOffset: 1,
    ...holdingTitle,
  },
  { metalReferenceId: COBALT_REF, payablePct: '46', qpRule: 'fixed_month', qpMonth: '2019-04' },
];
const contract = (extra: Record<string, unknown> = {}) => ({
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
      quantity: '1643518.52',
      unit: 'kg',
      quality: [
        { element: 'H2O', percentage: '46', basis: 'NWW' },
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'Co', percentage: '4', basis: 'NDW' },
      ],
      pricing,
    },
  ],
  ...extra,
});

async function seedOnly(db: TestDb): Promise<Tenant> {
  await seedOrgWithUser(db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u_hedge',
    email: 'hedge@x.test',
    role: 'admin',
  });
  await runSqlFile(db, 'db/reset-demo.sql');
  return tenantFor(db);
}

describe('delivery date changes rebuild the hedging lines', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
  });
  afterEach(async () => {
    await db.close();
  });

  const lineOf = async (tenant: Tenant, id: string, metal: string) =>
    (await listMetalPricingLines(tenant, { contractId: id, kind: 'final' })).find(
      (l) => l.metal === metal
    );
  const active = async (tenant: Tenant, pricingLineId: string) =>
    (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive);

  it('AC1: entering the actual title transfer date rebuilds Ni on the recalculated QP; the contract-fixed Co QP is untouched', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    const ni = await lineOf(tenant, id, 'Nickel');
    const co = await lineOf(tenant, id, 'Cobalt');
    expect(ni).toMatchObject({ qpStart: '2019-01-01', qpEstimated: true });
    const coBefore = await hedgingLinesFor(tenant, co?.id ?? '');

    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2018-12-10',
    });
    expect(await lineOf(tenant, id, 'Nickel')).toMatchObject({
      qpStart: '2019-02-01',
      qpEnd: '2019-02-28',
      qpEstimated: false,
    });
    expect(
      (await active(tenant, ni?.id ?? '')).every((l) => l.quoteDay.startsWith('2019-02'))
    ).toBe(true);
    const coAfter = await hedgingLinesFor(tenant, co?.id ?? '');
    expect(coAfter.map((l) => l.id)).toEqual(coBefore.map((l) => l.id));
    expect(await lineOf(tenant, id, 'Cobalt')).toMatchObject({ qpStart: '2019-04-01' });
  });

  it('AC1: a contract save with a changed date rebuilds the lines as well', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    await updateContract(tenant, id, contract({ holdingTitleDate: '2019-01-10' }));
    expect(await lineOf(tenant, id, 'Nickel')).toMatchObject({
      qpStart: '2019-02-01',
      qpEstimated: false,
    });
    expect((await listContractChanges(tenant, id)).map((c) => c.metal)).toContain('Nickel');
  });

  it('AC3: the change is written to the contract history with old and new QP, the lines moved and the quantity per month', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    expect(await listContractChanges(tenant, id)).toEqual([]);
    const ni = await lineOf(tenant, id, 'Nickel');
    const before = await active(tenant, ni?.id ?? '');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2018-12-10',
    });
    const changes = await listContractChanges(tenant, id);
    const final = changes.find((c) => c.metal === 'Nickel' && c.kind === 'final');
    expect(final).toMatchObject({
      oldQp: { start: '2019-01-01', end: '2019-01-31', estimated: true },
      newQp: { start: '2019-02-01', end: '2019-02-28', estimated: false },
      linesRemoved: before.length,
      linesKept: 0,
      quantityBefore: { '2019-01': '355000.00032' },
      quantityAfter: { '2019-02': '355000.00032' },
    });
    expect(final?.linesAdded).toBe(20);
    // The provisional QP (first 10 business days of the title month) moved too and is in the history.
    expect(changes.some((c) => c.metal === 'Nickel' && c.kind === 'provisional')).toBe(true);
    // Cobalt is fixed by the contract: nothing about it.
    expect(changes.some((c) => c.metal === 'Cobalt')).toBe(false);
    const overview = await getContractOverview(tenant, id);
    expect(overview?.changes.length).toBe(changes.length);
  });

  it('AC5: Ni moving from January to February with no published prices is in the history only, not on the hedging report', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    const ni = await lineOf(tenant, id, 'Nickel');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2018-12-10',
    });
    const all = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(all.some((l) => l.isReversal)).toBe(false);
    expect(all.every((l) => l.quoteDay.startsWith('2019-02'))).toBe(true);
    const report = await listHedgingLineRows(tenant, { contractId: id, metal: 'Nickel' });
    expect(report.lines.filter((l) => l.isReversal || Number(l.quantityKg) < 0)).toEqual([]);
    expect(hedgingTotals(report.lines).quantityKg).toBe('355000.00032');
    const change = (await listContractChanges(tenant, id)).find(
      (c) => c.metal === 'Nickel' && c.kind === 'final'
    );
    expect(change?.onHedgingReport).toBe(false);
  });

  it('AC4: a negative original line and a positive new line show when the old or new QP has published prices', async () => {
    const tenant = await hedgileWithQuoteTable(db); // January and February 2019 are published
    const id = await createContract(tenant, contract(), '2018-11-18');
    const ni = await lineOf(tenant, id, 'Nickel');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2018-12-10',
    });
    const all = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(all.filter((l) => l.isReversal)).toHaveLength(22);
    const report = await listHedgingLineRows(tenant, { contractId: id, metal: 'Nickel' });
    expect(report.lines.filter((l) => Number(l.quantityKg) < 0)).toHaveLength(22);
    expect(hedgingTotals(report.lines).quantityKg).toBe('355000.00032');
    const change = (await listContractChanges(tenant, id)).find(
      (c) => c.metal === 'Nickel' && c.kind === 'final'
    );
    expect(change?.onHedgingReport).toBe(true);
  });

  it('AC4: a date confirmed after the QP has started shows the reversal pair even when no price is published for it', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    const ni = await lineOf(tenant, id, 'Nickel');
    // It is already 5 February 2019 when we learn the certificate was issued in January: M+1 = February
    // has started, and the date is confirmed late.
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10', {
      today: '2019-02-05',
    });
    const all = await hedgingLinesFor(tenant, ni?.id ?? '');
    expect(all.filter((l) => l.isReversal)).toHaveLength(22);
    const change = (await listContractChanges(tenant, id)).find(
      (c) => c.metal === 'Nickel' && c.kind === 'final'
    );
    expect(change).toMatchObject({ onHedgingReport: true });
    expect(change?.reportedBecause).toMatch(/confirmed after the QP/);
  });

  it('AC2: deliveries spread over several months each get their own QP month and lines; the metal total stays the contract total', async () => {
    const tenant = await seedOnly(db);
    const id = await createContract(tenant, contract(), '2018-11-18');
    const [item] = await listContractItems(tenant, id);
    const callOffId = await createCallOff(
      tenant,
      {
        contractId: id,
        itemId: item?.id,
        quantity: '600000',
        unit: 'kg',
        callOffDate: '2018-12-01',
      },
      '2018-12-01'
    );
    const lots: string[] = [];
    for (const [date, nww] of [
      ['2018-12-10', '300000'], // 64,800 kg Ni, 6,480 kg Co
      ['2019-01-10', '200000'], // 43,200 kg Ni, 4,320 kg Co
    ] as const) {
      const deliveryId = await createDelivery(
        tenant,
        { callOffId, deliveryDate: date },
        '2018-12-20'
      );
      lots.push(
        await createLot(
          tenant,
          {
            deliveryId,
            nww,
            h2oPct: '46',
            deliveryDate: date,
            storageLocationId: 'sloc_hedgile_hk_main',
            elements: [
              { element: 'Ni', percentage: '40' },
              { element: 'Co', percentage: '4' },
            ],
          },
          '2018-12-20'
        )
      );
    }
    const ni = await lineOf(tenant, id, 'Nickel');
    const rows = await active(tenant, ni?.id ?? '');
    const months = (lotId: string | null) => [
      ...new Set(rows.filter((r) => r.lotId === lotId).map((r) => r.quoteDay.slice(0, 7))),
    ];
    expect(months(lots[0] as string)).toEqual(['2019-01']); // December delivery, M+1
    expect(months(lots[1] as string)).toEqual(['2019-02']); // January delivery, M+1
    expect(months(null)).toEqual(['2019-01']); // the rest stays on the contract-level estimate
    const kgOf = (lotId: string | null) =>
      hedgingTotals(rows.filter((r) => r.lotId === lotId)).quantityKg;
    expect(kgOf(lots[0] as string)).toBe('64800.00000');
    expect(kgOf(lots[1] as string)).toBe('43200.00000');
    expect(kgOf(null)).toBe('247000.00032');
    expect(hedgingTotals(rows).quantityKg).toBe('355000.00032');
    // Co is fixed by the contract: every share stays in April and the total is the contract's.
    const co = await lineOf(tenant, id, 'Cobalt');
    const coRows = await active(tenant, co?.id ?? '');
    expect(coRows.every((r) => r.quoteDay.startsWith('2019-04'))).toBe(true);
    expect(hedgingTotals(coRows).quantityKg).toBe(co?.quantityKg);

    // Changing the date of the second delivery's lot moves only that share (to M+1 = March).
    const second = await listLotInput(tenant, lots[1] as string);
    await updateLot(tenant, lots[1] as string, { ...second, deliveryDate: '2019-02-10' });
    const after = await active(tenant, ni?.id ?? '');
    const monthsAfter = (lotId: string | null) => [
      ...new Set(after.filter((r) => r.lotId === lotId).map((r) => r.quoteDay.slice(0, 7))),
    ];
    expect(monthsAfter(lots[1] as string)).toEqual(['2019-03']);
    expect(monthsAfter(lots[0] as string)).toEqual(['2019-01']);
    expect(hedgingTotals(after).quantityKg).toBe('355000.00032');
    // the first delivery's lines were left alone (same ids)
    const firstIds = (r: typeof rows) =>
      r
        .filter((l) => l.lotId === lots[0])
        .map((l) => l.id)
        .sort();
    expect(firstIds(after)).toEqual(firstIds(rows));
  });
});

async function listLotInput(tenant: Tenant, lotId: string) {
  const { getLot } = await import('../deliveries/deliveries.server');
  const lot = await getLot(tenant, lotId);
  if (!lot) throw new Error('lot missing');
  return {
    deliveryId: lot.deliveryId,
    nww: lot.nwwKg,
    h2oPct: lot.h2oPct,
    ndw: lot.ndwKg,
    storageLocationId: lot.storageLocationId,
    deliveryDate: lot.deliveryDate,
    elements: lot.elements.map((e) => ({ element: e.element, percentage: e.percentage })),
  };
}
