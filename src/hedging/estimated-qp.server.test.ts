import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract, recordContractEvent } from '../contracts/contracts.server';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { bestEventDate } from './event-date';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { hedgingTotals, isActive } from './lines';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

/**
 * PC000001-like contract (Glencore): delivery 2018-12-15, expected delivery month 2018-12, no holding and
 * title date yet. Ni final = M+1 of the H&T certificate month, Ni and Co provisional = first 10 business
 * days of the H&T certificate month, Co final = April 2019 (fixed by the contract).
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
  {
    kind: 'provisional',
    metalReferenceId: NICKEL_REF,
    payablePct: '70',
    qpRule: 'first_n_business_days',
    qpN: 10,
    qpOffset: 0,
    ...holdingTitle,
  },
  { metalReferenceId: COBALT_REF, payablePct: '46', qpRule: 'fixed_month', qpMonth: '2019-04' },
  {
    kind: 'provisional',
    metalReferenceId: COBALT_REF,
    payablePct: '46',
    qpRule: 'first_n_business_days',
    qpN: 10,
    qpOffset: 0,
    ...holdingTitle,
  },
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

describe('pricing lines on the best-estimate event date', () => {
  let db: TestDb;
  let tenant: Tenant;
  let id: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    id = await createContract(tenant, contract(), '2018-11-18');
  });
  afterEach(async () => {
    await db.close();
  });

  const lines = (kind: 'final' | 'provisional') =>
    listMetalPricingLines(tenant, { contractId: id, kind });
  const ni = async (kind: 'final' | 'provisional') =>
    (await lines(kind)).find((l) => l.metal === 'Ni' || l.metal === 'Nickel');
  const co = async (kind: 'final' | 'provisional') =>
    (await lines(kind)).find((l) => l.metal === 'Co' || l.metal === 'Cobalt');
  const active = async (pricingLineId: string) =>
    (await hedgingLinesFor(tenant, pricingLineId)).filter(isActive);

  it('AC1: every payable metal has one provisional and one final pricing line; only the final has hedging lines', async () => {
    const all = await listMetalPricingLines(tenant, { contractId: id });
    expect(all.map((l) => `${l.metal}:${l.kind}`).sort()).toEqual([
      'Cobalt:final',
      'Cobalt:provisional',
      'Nickel:final',
      'Nickel:provisional',
    ]);
    for (const l of all) {
      if (l.kind === 'provisional') {
        expect(l.hedgingLineCount).toBe(0);
        expect(await hedgingLinesFor(tenant, l.id)).toEqual([]);
      } else expect(l.hedgingLineCount).toBeGreaterThan(0);
    }
  });

  it('AC1: a metal with no provisional condition still gets a provisional line (default QP)', async () => {
    const plain = await createContract(
      tenant,
      contract({
        items: [{ ...contract().items[0], pricing: [pricing[0], pricing[2]] }],
      }),
      '2018-11-18'
    );
    const all = await listMetalPricingLines(tenant, { contractId: plain });
    expect(all.map((l) => `${l.metal}:${l.kind}`).sort()).toEqual([
      'Cobalt:final',
      'Cobalt:provisional',
      'Nickel:final',
      'Nickel:provisional',
    ]);
    const prov = all.find((l) => l.metal === 'Nickel' && l.kind === 'provisional');
    expect(prov).toMatchObject({ qpStart: '2018-12-03', qpEnd: '2018-12-14', hedgingLineCount: 0 });
  });

  it('AC2: an event QP with no confirmed date is built from the best estimate, nothing is left empty', async () => {
    for (const l of await listMetalPricingLines(tenant, { contractId: id })) {
      expect(l.quantityKg, `${l.metal} ${l.kind}`).not.toBeNull();
      expect(l.qpStart).not.toBeNull();
      expect(l.price).not.toBeNull();
      expect(l.priceStatus).not.toBe('UNPRICED');
    }
    const nickel = await ni('final');
    expect(nickel?.qpEstimated).toBe(true);
    expect((await active(nickel?.id ?? '')).length).toBeGreaterThan(0);
  });

  it('AC2: the fallback order is the confirmed date, the other event date, the expected month, the start date', () => {
    const dates = {
      startDate: '2018-11-18',
      deliveryDate: '2018-12-15',
      holdingTitleDate: '2018-12-20',
      expectedDeliveryMonth: '2018-12',
    };
    const event = 'holding_title_certificate' as const;
    expect(bestEventDate(event, dates)).toEqual({
      date: '2018-12-20',
      confirmed: true,
      source: 'confirmed',
    });
    expect(bestEventDate(event, { ...dates, holdingTitleDate: null })).toMatchObject({
      date: '2018-12-15',
      confirmed: false,
      source: 'other event date',
    });
    expect(
      bestEventDate(event, { ...dates, holdingTitleDate: null, deliveryDate: null })
    ).toMatchObject({ date: '2018-12-15', confirmed: false, source: 'expected delivery month' });
    expect(
      bestEventDate(event, {
        ...dates,
        holdingTitleDate: null,
        deliveryDate: null,
        expectedDeliveryMonth: null,
      })
    ).toMatchObject({ date: '2018-11-18', confirmed: false, source: 'contract start date' });
  });

  it('AC2: with only the expected delivery month the Ni final QP is still January 2019', async () => {
    const other = await createContract(
      tenant,
      contract({ deliveryDate: null, expectedDeliveryMonth: '2018-12' }),
      '2018-11-18'
    );
    const nickel = (await listMetalPricingLines(tenant, { contractId: other, kind: 'final' })).find(
      (l) => l.metal === 'Nickel'
    );
    expect(nickel).toMatchObject({ qpStart: '2019-01-01', qpEnd: '2019-01-31', qpEstimated: true });
  });

  it('AC3: Ni final 2019-01-01..2019-01-31, Ni provisional first 10 business days of December 2018, Co final April 2019', async () => {
    expect(await ni('final')).toMatchObject({
      qpMonth: '2019-01',
      qpStart: '2019-01-01',
      qpEnd: '2019-01-31',
      qpType: 'avg',
      referenceName: 'LME Nickel Cash Settlement',
    });
    expect(await ni('provisional')).toMatchObject({
      qpStart: '2018-12-03',
      qpEnd: '2018-12-14',
    });
    expect(await co('final')).toMatchObject({
      qpMonth: '2019-04',
      qpStart: '2019-04-01',
      qpEnd: '2019-04-30',
      qpEstimated: false,
    });
  });

  it('AC5: hedging lines on the estimated Jan 2019 QP are Not Yet Fixed although January prices exist; a contract-fixed QP is Fixed', async () => {
    const nickel = await ni('final');
    const rows = await active(nickel?.id ?? '');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.price !== null && r.priceDate === r.quoteDay)).toBe(true);
    expect(rows.some((r) => r.status === 'KNOWN')).toBe(false);
    expect(nickel?.priceStatus).toBe('LAST_KNOWN');
    const cobalt = await co('final');
    expect((await active(cobalt?.id ?? '')).every((r) => r.status === 'KNOWN')).toBe(true);
    expect(cobalt?.qpEstimated).toBe(false);
  });

  it('AC5: confirming the date (same QP month) turns the lines Fixed in place; a later change reverses and recreates them', async () => {
    const nickel = await ni('final');
    const before = await hedgingLinesFor(tenant, nickel?.id ?? '');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2018-12-20');
    const confirmed = await ni('final');
    expect(confirmed?.qpEstimated).toBe(false);
    const after = await hedgingLinesFor(tenant, nickel?.id ?? '');
    // same lines (no reversals), now Fixed
    expect(after.map((l) => l.id).sort()).toEqual(before.map((l) => l.id).sort());
    expect(after.every((l) => l.status === 'KNOWN')).toBe(true);
    expect(confirmed?.priceStatus).toBe('KNOWN');

    // the title certificate is issued in January: M+1 is February, the KNOWN lines are reversed, not edited
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10');
    const moved = await ni('final');
    expect(moved).toMatchObject({ qpStart: '2019-02-01', qpEnd: '2019-02-28', qpEstimated: false });
    const all = await hedgingLinesFor(tenant, nickel?.id ?? '');
    expect(all.filter((l) => l.isReversal)).toHaveLength(before.length);
    expect(hedgingTotals(all).quantityKg).toBe(hedgingTotals(before).quantityKg);
    expect((await active(nickel?.id ?? '')).every((l) => l.quoteDay.startsWith('2019-02'))).toBe(
      true
    );
  });

  it('AC5: replacing an estimate by a different month reverses the estimated lines and rebuilds them', async () => {
    const nickel = await ni('final');
    const before = await active(nickel?.id ?? '');
    await recordContractEvent(tenant, id, 'holding_title_certificate', '2019-01-10');
    const rows = await hedgingLinesFor(tenant, nickel?.id ?? '');
    expect(rows.filter((l) => l.isReversal)).toHaveLength(before.length);
    expect((await active(nickel?.id ?? '')).every((l) => l.quoteDay.startsWith('2019-02'))).toBe(
      true
    );
    expect((await ni('final'))?.qpEstimated).toBe(false);
  });

  it('AC6: one hedging line per quote day of the reference calendar, adding up to the contained metal', async () => {
    const nickel = await ni('final');
    const rows = await active(nickel?.id ?? '');
    expect(rows).toHaveLength(22);
    expect(new Set(rows.map((r) => r.quoteDay)).size).toBe(22);
    expect(hedgingTotals(rows).quantityKg).toBe(nickel?.quantityKg);
    const cobalt = await co('final');
    const coRows = await active(cobalt?.id ?? '');
    expect(coRows).toHaveLength(7);
    expect(hedgingTotals(coRows).quantityKg).toBe(cobalt?.quantityKg);
  });
});
