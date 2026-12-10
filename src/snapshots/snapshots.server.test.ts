import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAnalysis,
  createSpecimen,
  get,
  post,
  setupApp,
  type Setup,
  type Specimen,
} from '../checks/test-support';
import { call } from '../test/context';
import type { Waterfall, Snapshot } from './model';
import { sumBars } from './model';

/**
 * Purchase order P118317 (workbook sheets PO and Supply_Chain: Glencore, M-0001) through its events:
 * contracting on 2018-11-18, the goods receipt (1,826,872 kg, 48 % water, Ni 38.7 %, Co 2.5 %), its PA
 * analysis, the provisional invoice of 2018-12-20, a new Ni price and the final invoice (1,822,932 kg,
 * Ni 38.26 %, Co 2.39 %). The workbook's contract value is 3,259,110.37 and its provisional invoice
 * 2,185,755.55 (it rounds the contained kg first; exact arithmetic gives 2,185,755.56).
 */
describe('value snapshots of P118317', () => {
  let s: Setup;
  let chain: Specimen;
  let invoiceIds: { provisional: string; final: string };

  const snapshots = async () =>
    (await get<{ snapshots: Snapshot[] }>(s, `/api/snapshots/contracts/${chain.contractId}`))
      .snapshots;

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    const provisional = await post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      lines: [
        { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
        { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
      ],
    });
    // a market update: the first LME nickel price of January 2019
    await post(s, '/api/market-data/metals/ref_lme_ni_cash/prices', {
      date: '2019-01-02',
      value: '11500',
      postingDate: '2019-01-02',
    });
    const final = await post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'final',
      invoiceDate: '2019-07-08',
      postingDate: '2019-07-08',
      nww: '1822932',
      ndw: '946830.8808',
      lines: [
        { element: 'Ni', assayPct: '38.26', payablePct: '70', metalPrice: '11454.545' },
        { element: 'Co', assayPct: '2.39', payablePct: '46', metalPrice: '33321.42857' },
      ],
    });
    invoiceIds = { provisional, final };
  });

  it('AC1: every event stores a snapshot with the value split into metal and non-metal and its inputs', async () => {
    const list = await snapshots();
    expect(list.map((x) => x.event)).toEqual([
      'contracting',
      'goods_receipt',
      'quality_update',
      'provisional_invoice',
      'market_update',
      'final_invoice',
    ]);
    for (const snap of list) {
      expect(snap.contractId).toBe(chain.contractId);
      expect(snap.currency).toBe('USD');
      expect(Number(snap.metalValue) + Number(snap.nonMetalValue)).toBeCloseTo(
        Number(snap.totalValue),
        2
      );
      expect(snap.inputs.nwwKg).toBeTruthy();
      expect(snap.inputs.metals.map((m) => m.element)).toEqual(['Ni', 'Co']);
      expect(snap.inputs.charges).toEqual([
        { code: 'S&H', amountPerWmt: '80', unitBasis: 'wmt', direction: 'deduct', element: null },
        { code: 'TC', amountPerWmt: '35', unitBasis: 'wmt', direction: 'deduct', element: null },
      ]);
    }
  });

  it('AC1: the contracting snapshot is the contract value of the workbook (3,259,110.37)', async () => {
    const [contracting] = await snapshots();
    // 1,643,518.52 kg NWW at 46 % water, Ni 40 % and Co 4 %, 70 % / 46 % payable, at the last known
    // prices on the contract date (Ni 11.28, Co 39.5 USD/kg); S&H 80 + TC 35 per WMT
    expect(contracting?.inputs).toMatchObject({
      nwwKg: '1643518.52',
      h2oPct: '46',
      metals: [
        { element: 'Ni', assayPct: '40', payablePct: '70', priceKg: '11.28' },
        { element: 'Co', assayPct: '4', payablePct: '46', priceKg: '39.5' },
      ],
    });
    expect(contracting).toMatchObject({
      metalValue: '3448115.00',
      nonMetalValue: '-189004.63',
      totalValue: '3259110.37',
    });
  });

  it('AC1: the provisional invoice snapshot carries the invoice figures (S&H 146,149.76 and TC 63,940.52 as in the workbook)', async () => {
    const list = await snapshots();
    const provisional = list.find((x) => x.event === 'provisional_invoice');
    expect(provisional).toMatchObject({
      objectId: invoiceIds.provisional,
      metalValue: '2395845.84',
      nonMetalValue: '-210090.28',
      totalValue: '2185755.56',
    });
    expect(provisional?.inputs).toMatchObject({ nwwKg: '1826872', h2oPct: '48' });
  });

  it('AC1: the goods receipt and the quality update use the lot and its analysis', async () => {
    const list = await snapshots();
    expect(list.find((x) => x.event === 'goods_receipt')?.inputs).toMatchObject({
      nwwKg: '1826872',
      h2oPct: '48',
      sources: { quantity: 'lots', quality: 'lots' },
    });
    expect(list.find((x) => x.event === 'quality_update')?.inputs.sources.quality).toBe(
      'PA analysis'
    );
    expect(list.find((x) => x.event === 'market_update')?.inputs.sources.price).toMatch(
      /provisional QP/
    );
  });

  it('AC1: each snapshot figure has provenance with its formula and inputs', async () => {
    const [contracting] = await snapshots();
    for (const field of ['metalValue', 'nonMetalValue', 'totalValue']) {
      const res = await get<{ latest: { value: string; formula: string; inputs: unknown[] } }>(
        s,
        `/api/provenance?objectType=value_snapshot&objectId=${contracting?.id}&field=${field}`
      );
      expect(res.latest.formula).toBeTruthy();
      expect(res.latest.value).toBe(
        field === 'metalValue'
          ? '3448115.00'
          : field === 'nonMetalValue'
            ? '-189004.63'
            : '3259110.37'
      );
      expect(res.latest.inputs.length).toBeGreaterThan(0);
    }
  });

  it('AC1: a market update after the final invoice adds no snapshot (the contract is settled)', async () => {
    const before = (await snapshots()).length;
    await post(s, '/api/market-data/metals/ref_lme_ni_cash/prices', {
      date: '2019-01-03',
      value: '11600',
      postingDate: '2019-01-03',
    });
    expect((await snapshots()).length).toBe(before);
  });

  it('AC2: the change from Contracting to the Final invoice is attributed quantity, quality, market price, pricing conditions', async () => {
    const list = await snapshots();
    const first = list[0] as Snapshot;
    const last = list[list.length - 1] as Snapshot;
    const w = await get<{ waterfall: Waterfall }>(
      s,
      `/api/snapshots/contracts/${chain.contractId}/waterfall?start=${first.id}&end=${last.id}`
    );
    const bars = w.waterfall.attribution.bars;
    expect(bars.map((b) => b.driver)).toEqual(['quantity', 'quality', 'market', 'conditions']);
    // quantity: 1,822,932 instead of 1,643,518.52 kg NWW, valued at the contracting quality and price
    expect(Number(bars[0]?.total)).toBeGreaterThan(0);
    expect(bars[0]?.inputs).toEqual([
      { name: 'NWW', from: '1643518.52', to: '1822932', unit: 'kg' },
    ]);
  });

  it('AC3: the bars from Contracting to the Final invoice add up exactly to the change of the stored values', async () => {
    const list = await snapshots();
    const first = list[0] as Snapshot;
    const last = list[list.length - 1] as Snapshot;
    const w = await get<{ waterfall: Waterfall }>(
      s,
      `/api/snapshots/contracts/${chain.contractId}/waterfall`
    );
    expect(w.waterfall.start.id).toBe(first.id);
    expect(w.waterfall.end.id).toBe(last.id);
    // 3,041,867.20 (final, exact) - 3,259,110.37 (contracting)
    expect(last.totalValue).toBe('3041867.20');
    expect(w.waterfall.attribution.totalChange).toBe('-217243.17');
    expect(sumBars(w.waterfall.attribution.bars)).toBe('-217243.17');
  });

  it('AC3: every pair of events adds up exactly', async () => {
    const list = await snapshots();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i] as Snapshot;
        const b = list[j] as Snapshot;
        if (a.event === 'final_invoice') continue;
        const w = await get<{ waterfall: Waterfall }>(
          s,
          `/api/snapshots/contracts/${chain.contractId}/waterfall?start=${a.id}&end=${b.id}`
        );
        const cents = (t: string) => BigInt(t.replace('.', ''));
        expect(cents(w.waterfall.attribution.totalChange)).toBe(
          cents(b.totalValue) - cents(a.totalValue)
        );
        expect(cents(sumBars(w.waterfall.attribution.bars))).toBe(
          cents(w.waterfall.attribution.totalChange)
        );
      }
    }
  });

  it('a snapshot failure never fails the write it follows', async () => {
    // a contract in another currency cannot be valued in USD: the contract is saved, no snapshot
    const res = await call(s.t.app, s.t.env, 'POST', '/api/contracts', {
      cookie: s.cookie,
      body: {
        direction: 'purchase',
        partnerId: 'bp_glencore',
        startDate: '2019-01-01',
        endDate: '2019-12-31',
        currency: 'EUR',
        items: [{ materialId: 'mat_m0001', quantity: '10', unit: 'mt' }],
      },
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const body = await get<{ snapshots: Snapshot[] }>(s, `/api/snapshots/contracts/${id}`);
    expect(body.snapshots).toEqual([]);
  });
});
