import { beforeAll, describe, expect, it } from 'vitest';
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
import type { Snapshot, Waterfall } from './model';

interface Response {
  events: Snapshot[];
  waterfall: Waterfall | null;
}

/** P118317 through contracting, goods receipt, PA analysis, provisional invoice and final invoice. */
describe('variance waterfall API', () => {
  let s: Setup;
  let chain: Specimen;
  let events: Snapshot[];

  const waterfall = (query = '') =>
    call(
      s.t.app,
      s.t.env,
      'GET',
      `/api/snapshots/contracts/${chain.contractId}/waterfall${query}`,
      {
        cookie: s.cookie,
      }
    );

  beforeAll(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    await post(s, '/api/invoices', {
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
    await post(s, '/api/invoices', {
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
    events = (await get<Response>(s, `/api/snapshots/contracts/${chain.contractId}/waterfall`))
      .events;
  });

  it('AC1: without a choice the waterfall runs from Contracting to the Final invoice', async () => {
    const body = (await (await waterfall()).json()) as Response;
    expect(body.waterfall?.start.event).toBe('contracting');
    expect(body.waterfall?.end.event).toBe('final_invoice');
    expect(body.waterfall?.attribution.bars.map((b) => b.driver)).toEqual([
      'quantity',
      'quality',
      'market',
      'conditions',
    ]);
    expect(body.events.map((e) => e.event)).toEqual([
      'contracting',
      'goods_receipt',
      'quality_update',
      'provisional_invoice',
      'final_invoice',
    ]);
  });

  it('AC2: any event but the Final invoice can be the start', async () => {
    for (const event of events.slice(0, -1)) {
      const last = events[events.length - 1] as Snapshot;
      const res = await waterfall(`?start=${event.id}&end=${last.id}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Response;
      expect(body.waterfall?.start.id).toBe(event.id);
    }
  });

  it('AC2: the Final invoice cannot be the start', async () => {
    const final = events[events.length - 1] as Snapshot;
    const res = await waterfall(`?start=${final.id}&end=${final.id}`);
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/final invoice/i);
  });

  it('AC2: the end must follow the start', async () => {
    const [first, second] = events as [Snapshot, Snapshot];
    for (const [start, end] of [
      [second, first],
      [second, second],
    ] as const) {
      const res = await waterfall(`?start=${start.id}&end=${end.id}`);
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).toMatch(/after the start/);
    }
  });

  it('AC2: an event of another contract is refused', async () => {
    const res = await waterfall(`?start=nope&end=${events[1]?.id}`);
    expect(res.status).toBe(400);
  });

  it('AC4: each bar carries the inputs behind it, from the start event and to the end event', async () => {
    const body = (await (await waterfall()).json()) as Response;
    const bars = body.waterfall?.attribution.bars ?? [];
    const quantity = bars.find((b) => b.driver === 'quantity');
    expect(quantity?.inputs).toEqual([
      { name: 'NWW', from: '1643518.52', to: '1822932', unit: 'kg' },
    ]);
    const market = bars.find((b) => b.driver === 'market');
    expect(market?.inputs.map((i) => i.name)).toEqual(['Ni price', 'Co price']);
    const conditions = bars.find((b) => b.driver === 'conditions');
    expect(conditions?.inputs.map((i) => i.name)).toEqual(
      expect.arrayContaining(['Ni payable', 'Co payable', 'S&H per WMT', 'TC per WMT'])
    );
  });
});
