import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail } from '../contracts/contracts';
import { createSampleContract, json, setupApp, type Setup } from '../contracts/test-support';
import type { CallOff, Delivery, Lot, Totals } from '../deliveries/deliveries';
import { call } from '../test/context';

describe('call-offs, deliveries and lots', () => {
  let s: Setup;
  let contractId: string;
  let itemId: string;

  const post = (path: string, body: unknown) =>
    call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  async function callOff(quantity = '2000'): Promise<string> {
    const res = await post('/api/call-offs', {
      contractId,
      itemId,
      quantity,
      unit: 'mt',
      callOffDate: '2019-02-01',
    });
    expect(res.status).toBe(201);
    return (await json<{ id: string }>(res)).id;
  }
  async function delivery(callOffId: string): Promise<string> {
    const res = await post('/api/deliveries', {
      callOffId,
      deliveryDate: '2019-03-01',
      containerType: 'QNVU/RNOU',
    });
    expect(res.status).toBe(201);
    return (await json<{ id: string }>(res)).id;
  }
  const lotBody = (deliveryId: string, overrides: Record<string, unknown> = {}) => ({
    deliveryId,
    nww: '50000',
    unit: 'kg',
    h2oPct: '46',
    storageLocationId: 'sloc_hedgile_hk_main',
    deliveryDate: '2019-03-05',
    elements: [
      { element: 'Ni', percentage: '40' },
      { element: 'Co', percentage: '4' },
    ],
    ...overrides,
  });

  beforeEach(async () => {
    s = await setupApp();
    contractId = await createSampleContract(s);
    const contract = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    itemId = contract.items[0]?.id ?? '';
  });

  it('AC1 a contract holds n call-offs, a call-off n deliveries, a delivery n lots', async () => {
    const co1 = await callOff();
    const co2 = await callOff('1000');
    const d1 = await delivery(co1);
    const d2 = await delivery(co1);
    const d3 = await delivery(co2);
    for (const d of [d1, d1, d2, d3]) {
      expect((await post('/api/lots', lotBody(d))).status).toBe(201);
    }
    const callOffs = await json<{ callOffs: CallOff[] }>(
      await get(`/api/call-offs?contractId=${contractId}`)
    );
    expect(callOffs.callOffs.map((c) => c.number)).toEqual(['PC000001/01', 'PC000001/02']);
    const deliveries = await json<{ deliveries: Delivery[] }>(
      await get(`/api/deliveries?callOffId=${co1}`)
    );
    expect(deliveries.deliveries.map((d) => d.number)).toEqual(['PC000001/01/1', 'PC000001/01/2']);
    const lots = await json<{ lots: Lot[] }>(await get(`/api/lots?deliveryId=${d1}`));
    expect(lots.lots.map((l) => l.number)).toEqual(['PC000001/01/1/01', 'PC000001/01/1/02']);
    const all = await json<{ lots: Lot[] }>(await get(`/api/lots?contractId=${contractId}`));
    expect(all.lots).toHaveLength(4);
    const purchasing = await json<{ lots: Lot[] }>(await get('/api/lots?direction=purchase'));
    expect(purchasing.lots).toHaveLength(4);
    expect((await json<{ lots: Lot[] }>(await get('/api/lots?direction=sales'))).lots).toEqual([]);
  });

  it('AC1 refuses a call-off, delivery or lot whose parent is not found, an item of another contract or a closed contract', async () => {
    expect(
      (
        await post('/api/call-offs', {
          contractId: 'con_nope',
          itemId,
          quantity: '1',
          unit: 'mt',
          callOffDate: '2019-02-01',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await post('/api/call-offs', {
          contractId,
          itemId: 'ci_nope',
          quantity: '1',
          unit: 'mt',
          callOffDate: '2019-02-01',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await post('/api/call-offs', {
          contractId,
          itemId,
          quantity: '0',
          unit: 'mt',
          callOffDate: '2019-02-01',
        })
      ).status
    ).toBe(400);
    expect(
      (await post('/api/deliveries', { callOffId: 'co_nope', deliveryDate: '2019-03-01' })).status
    ).toBe(400);
    expect((await post('/api/lots', lotBody('dlv_nope'))).status).toBe(400);
    await s.t.db.execute("UPDATE contracts SET status = 'closed' WHERE id = $1", [contractId]);
    expect(
      (
        await post('/api/call-offs', {
          contractId,
          itemId,
          quantity: '1',
          unit: 'mt',
          callOffDate: '2019-02-01',
        })
      ).status
    ).toBe(400);
    expect((await get('/api/call-offs/co_nope')).status).toBe(404);
    expect((await get('/api/deliveries/dlv_nope')).status).toBe(404);
    expect((await get('/api/lots/lot_nope')).status).toBe(404);
  });

  it('AC2 a lot stores NWW, H2O %, NDW, metal % and kg per element, location, delivery date and posting date', async () => {
    const d = await delivery(await callOff());
    const res = await post('/api/lots', lotBody(d, { postingDate: '2019-03-06' }));
    const { id } = await json<{ id: string }>(res);
    const lot = await json<Lot>(await get(`/api/lots/${id}`));
    expect(lot).toMatchObject({
      nwwKg: '50000',
      h2oPct: '46',
      ndwKg: '27000',
      storageLocationId: 'sloc_hedgile_hk_main',
      deliveryDate: '2019-03-05',
      postingDate: '2019-03-06',
    });
    expect(lot.elements).toEqual([
      { element: 'Ni', percentage: '40', kg: '10800' },
      { element: 'Co', percentage: '4', kg: '1080' },
    ]);
    expect(lot.systemDate).toBeTruthy();
  });

  it('AC2 converts the weight to kg, rounds once at the end and takes a given NDW', async () => {
    const d = await delivery(await callOff());
    const converted = await json<{ id: string }>(
      await post('/api/lots', lotBody(d, { nww: '10', unit: 'mt', h2oPct: '12.5' }))
    );
    expect(await json<Lot>(await get(`/api/lots/${converted.id}`))).toMatchObject({
      nwwKg: '10000',
      ndwKg: '8750',
    });
    const given = await json<{ id: string }>(
      await post('/api/lots', lotBody(d, { nww: '1000', ndw: '540.123456', h2oPct: '46' }))
    );
    expect((await json<Lot>(await get(`/api/lots/${given.id}`))).ndwKg).toBe('540.12346');
  });

  it('AC2 refuses bad weights, elements over 100%, unknown location and future posting date', async () => {
    const d = await delivery(await callOff());
    expect((await post('/api/lots', lotBody(d, { nww: '-5' }))).status).toBe(400);
    expect((await post('/api/lots', lotBody(d, { h2oPct: '100' }))).status).toBe(400);
    expect((await post('/api/lots', lotBody(d, { ndw: '60000' }))).status).toBe(400);
    expect(
      (
        await post(
          '/api/lots',
          lotBody(d, {
            elements: [
              { element: 'Ni', percentage: '60' },
              { element: 'Co', percentage: '50' },
            ],
          })
        )
      ).status
    ).toBe(400);
    expect(
      (
        await post(
          '/api/lots',
          lotBody(d, {
            elements: [
              { element: 'Ni', percentage: '1' },
              { element: 'Ni', percentage: '2' },
            ],
          })
        )
      ).status
    ).toBe(400);
    expect((await post('/api/lots', lotBody(d, { storageLocationId: 'sloc_nope' }))).status).toBe(
      400
    );
    expect((await post('/api/lots', lotBody(d, { postingDate: '2999-01-01' }))).status).toBe(400);
    expect((await json<{ lots: Lot[] }>(await get('/api/lots'))).lots).toEqual([]);
  });

  it('AC2 records provenance for NDW and the kg of an element', async () => {
    const d = await delivery(await callOff());
    const { id } = await json<{ id: string }>(await post('/api/lots', lotBody(d)));
    const why = await json<{ latest: { formula: string; value: string } }>(
      await get(`/api/provenance?objectType=lot&objectId=${id}&field=ndwKg`)
    );
    expect(why.latest).toMatchObject({ formula: 'NWW × (100 − H2O %) / 100', value: '27000' });
    expect(
      (
        await get(
          `/api/provenance?objectType=lot&objectId=${id}&field=${encodeURIComponent('kg:Ni')}`
        )
      ).status
    ).toBe(200);
  });

  it('AC3 totals roll up from lots to delivery and contract', async () => {
    const co = await callOff();
    const d1 = await delivery(co);
    const d2 = await delivery(co);
    await post('/api/lots', lotBody(d1));
    await post('/api/lots', lotBody(d1, { nww: '10', unit: 'mt', h2oPct: '50' }));
    await post('/api/lots', lotBody(d2, { elements: [{ element: 'Ni', percentage: '10' }] }));
    const first = await json<Delivery & { totals: Totals }>(await get(`/api/deliveries/${d1}`));
    expect(first.totals).toEqual({
      deliveries: 1,
      lots: 2,
      nwwKg: '60000',
      ndwKg: '32000',
      elements: [
        { element: 'Ni', kg: '12800' },
        { element: 'Co', kg: '1280' },
      ],
    });
    const contract = await json<Totals>(await get(`/api/contracts/${contractId}/totals`));
    expect(contract).toMatchObject({ deliveries: 2, lots: 3, nwwKg: '110000', ndwKg: '59000' });
    expect(contract.elements).toEqual([
      { element: 'Ni', kg: '15500' },
      { element: 'Co', kg: '1280' },
    ]);
  });

  it('AC3 an empty contract has zero totals and an unknown contract is 404', async () => {
    expect(await json<Totals>(await get(`/api/contracts/${contractId}/totals`))).toEqual({
      deliveries: 0,
      lots: 0,
      nwwKg: '0',
      ndwKg: '0',
      elements: [],
    });
    expect((await get('/api/contracts/con_nope/totals')).status).toBe(404);
  });

  it('AC1 / AC4 the delivery page API: declared figures are saved with PUT and the outturn appears once lots exist', async () => {
    const d = await delivery(await callOff());
    const empty = await json<Delivery & { outturn: unknown }>(await get(`/api/deliveries/${d}`));
    expect(empty.declared.quantity).toBeNull();
    expect(empty.outturn).toBeNull();
    const put = await call(s.t.app, s.t.env, 'PUT', `/api/deliveries/${d}/declared`, {
      cookie: s.cookie,
      body: {
        declaredQuantity: '100',
        declaredUnit: 'mt',
        declaredSource: 'draft_survey',
        declaredH2oPct: '46',
        declaredAssays: [{ element: 'Ni', percentage: '40' }],
      },
    });
    expect(put.status).toBe(200);
    const bad = await call(s.t.app, s.t.env, 'PUT', `/api/deliveries/${d}/declared`, {
      cookie: s.cookie,
      body: { declaredQuantity: '100' },
    });
    expect(bad.status).toBe(400);
    expect((await post('/api/lots', lotBody(d))).status).toBe(201);
    const after = await json<
      Delivery & { outturn: { label: string; declared: string | null; lots: string }[] }
    >(await get(`/api/deliveries/${d}`));
    expect(after.declared).toMatchObject({ source: 'draft_survey', dmt: '54.00000' });
    expect(after.outturn.map((r) => [r.label, r.declared, r.lots])).toEqual([
      ['WMT', '100.00000', '50.00000'],
      ['DMT', '54.00000', '27.00000'],
      ['Ni', '21.60000', '10.80000'],
      ['Co', null, '1.08000'],
    ]);
  });
});
