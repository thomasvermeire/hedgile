import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail } from '../contracts/contracts';
import { createSampleContract, json, setupApp, type Setup } from '../contracts/test-support';
import type { Lot, Totals } from '../deliveries/deliveries';
import { call } from '../test/context';

describe('lots: override of NDW and editing', () => {
  let s: Setup;
  let contractId: string;
  let deliveryId: string;

  const send = (method: string, path: string, body?: unknown) =>
    call(s.t.app, s.t.env, method, path, { cookie: s.cookie, body });
  const lotBody = (overrides: Record<string, unknown> = {}) => ({
    deliveryId,
    nww: '25180',
    unit: 'kg',
    h2oPct: '8.3',
    storageLocationId: 'sloc_hedgile_hk_main',
    deliveryDate: '2019-03-05',
    elements: [
      { element: 'Ni', percentage: '1.84' },
      { element: 'Co', percentage: '0.12' },
    ],
    ...overrides,
  });
  async function newLot(overrides: Record<string, unknown> = {}): Promise<string> {
    const res = await send('POST', '/api/lots', lotBody(overrides));
    expect(res.status).toBe(201);
    return (await json<{ id: string }>(res)).id;
  }
  const getLot = async (id: string) => json<Lot>(await send('GET', `/api/lots/${id}`));
  const why = async (id: string, field: string) =>
    json<{ latest: { formula: string | null; trigger: string; mode: string; value: string } }>(
      await send(
        'GET',
        `/api/provenance?objectType=lot&objectId=${id}&field=${encodeURIComponent(field)}`
      )
    );

  beforeEach(async () => {
    s = await setupApp();
    contractId = await createSampleContract(s);
    const contract = await json<ContractDetail>(await send('GET', `/api/contracts/${contractId}`));
    const callOff = await json<{ id: string }>(
      await send('POST', '/api/call-offs', {
        contractId,
        itemId: contract.items[0]?.id,
        quantity: '2000',
        unit: 'mt',
        callOffDate: '2019-02-01',
      })
    );
    deliveryId = (
      await json<{ id: string }>(
        await send('POST', '/api/deliveries', {
          callOffId: callOff.id,
          deliveryDate: '2019-03-01',
        })
      )
    ).id;
  });

  it('AC5: a calculated NDW is stored unflagged, with its formula in the provenance', async () => {
    const id = await newLot();
    const lot = await getLot(id);
    // 25180 x (1 - 8.3 / 100) = 23090.06
    expect(lot).toMatchObject({ ndwKg: '23090.06', ndwOverridden: false });
    expect((await why(id, 'ndwKg')).latest).toMatchObject({
      formula: 'NWW × (100 − H2O %) / 100',
      mode: 'automatic',
    });
  });

  it('AC5: an overridden NDW is stored, flagged, and its provenance is manual instead of the formula', async () => {
    const id = await newLot({ ndw: '23000' });
    expect(await getLot(id)).toMatchObject({ ndwKg: '23000', ndwOverridden: true });
    expect((await why(id, 'ndwKg')).latest).toMatchObject({
      formula: null,
      trigger: 'manual',
      mode: 'manual',
      value: '23000',
    });
    // The metal kg follow the overridden NDW: 23000 x 1.84 % = 423.2
    expect((await getLot(id)).elements.find((e) => e.element === 'Ni')?.kg).toBe('423.2');
  });

  it('AC5: the list tells which lots are overridden', async () => {
    const calculated = await newLot();
    const overridden = await newLot({ ndw: '23000' });
    const { lots } = await json<{ lots: Lot[] }>(await send('GET', '/api/lots'));
    expect(lots.find((l) => l.id === calculated)?.ndwOverridden).toBe(false);
    expect(lots.find((l) => l.id === overridden)?.ndwOverridden).toBe(true);
  });

  it('AC5: editing a lot recalculates NDW and metal kg on the server, replaces the elements and rolls the totals up', async () => {
    const id = await newLot();
    const posted = (await getLot(id)).postingDate;
    const other = await newLot({ nww: '10000', h2oPct: '10', elements: [] });
    const res = await send(
      'PUT',
      `/api/lots/${id}`,
      lotBody({
        nww: '30000',
        h2oPct: '10',
        deliveryDate: '2019-03-06',
        elements: [{ element: 'Ni', percentage: '2' }],
      })
    );
    expect(res.status).toBe(200);
    const lot = await getLot(id);
    expect(lot).toMatchObject({
      number: 'PC000001/01/1/01',
      nwwKg: '30000',
      h2oPct: '10',
      ndwKg: '27000',
      ndwOverridden: false,
      deliveryDate: '2019-03-06',
      postingDate: posted,
    });
    expect(lot.elements).toEqual([{ element: 'Ni', percentage: '2', kg: '540' }]);
    expect((await getLot(other)).nwwKg).toBe('10000');
    const totals = await json<{ totals: Totals }>(
      await send('GET', `/api/deliveries/${deliveryId}`)
    );
    expect(totals.totals).toMatchObject({ lots: 2, nwwKg: '40000', ndwKg: '36000' });
    expect(totals.totals.elements).toEqual([{ element: 'Ni', kg: '540' }]);
    expect((await why(id, 'ndwKg')).latest.value).toBe('27000');
  });

  it('AC5: an override can be set and removed again when editing', async () => {
    const id = await newLot();
    await send('PUT', `/api/lots/${id}`, lotBody({ ndw: '23000' }));
    expect(await getLot(id)).toMatchObject({ ndwKg: '23000', ndwOverridden: true });
    expect((await why(id, 'ndwKg')).latest.trigger).toBe('manual');
    await send('PUT', `/api/lots/${id}`, lotBody());
    expect(await getLot(id)).toMatchObject({ ndwKg: '23090.06', ndwOverridden: false });
    expect((await why(id, 'ndwKg')).latest.formula).toBe('NWW × (100 − H2O %) / 100');
  });

  it('AC5: editing keeps the hedging sync honest: the lot lines follow the new metal kg', async () => {
    const id = await newLot();
    const activeKg = async () =>
      (
        await s.t.db.query<{ kg: string }>(
          `SELECT COALESCE(SUM(quantity_kg), 0)::text AS kg FROM metal_hedging_lines WHERE lot_id = $1`,
          [id]
        )
      )[0]?.kg;
    const before = await activeKg();
    await send('PUT', `/api/lots/${id}`, lotBody({ nww: '50000' }));
    const after = await activeKg();
    // Reversal lines net the old quantity off, the new lines carry the new one: the net moves with the lot.
    expect(Number(after)).toBeGreaterThan(Number(before));
  });

  it('AC5: editing refuses another delivery, a bad NDW, an unknown lot and a closed contract', async () => {
    const id = await newLot();
    const changed = await send('PUT', `/api/lots/${id}`, lotBody({ deliveryId: 'dlv_other' }));
    expect(changed.status).toBe(400);
    const bad = await send('PUT', `/api/lots/${id}`, lotBody({ ndw: '99999' }));
    expect(bad.status).toBe(400);
    expect((await getLot(id)).ndwKg).toBe('23090.06');
    expect((await send('PUT', '/api/lots/lot_nope', lotBody())).status).toBe(404);
    await s.t.db.execute(`UPDATE contracts SET status = 'closed' WHERE id = $1`, [contractId]);
    expect((await send('PUT', `/api/lots/${id}`, lotBody())).status).toBe(400);
  });

  it('AC5: a lot in a strategic build-up cannot be edited', async () => {
    const id = await newLot();
    const company = (
      await s.t.db.query<{ id: string }>('SELECT id FROM companies WHERE organisation_id = $1', [
        'org_hedgile',
      ])
    )[0]?.id;
    await s.t.db.execute(
      `INSERT INTO strategic_builds (id, organisation_id, number, company_id, metal, total_kg, total_value,
                                     auditor_notice_acknowledged, posting_date)
       VALUES ('sb_1', 'org_hedgile', 'SB000001', $1, 'Nickel', 1, 1, true, '2019-03-05')`,
      [company]
    );
    await s.t.db.execute(
      `INSERT INTO strategic_build_lots (id, organisation_id, build_id, lot_id, lot_number, contract_number,
                                         metal, metal_kg, unit_price, value)
       VALUES ('sbl_1', 'org_hedgile', 'sb_1', $1, 'x', 'y', 'Nickel', 1, 1, 1)`,
      [id]
    );
    const res = await send('PUT', `/api/lots/${id}`, lotBody({ nww: '1000' }));
    expect(res.status).toBe(400);
    expect((await getLot(id)).nwwKg).toBe('25180');
  });
});
