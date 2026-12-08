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
import { threeWayMatch } from '../checks/three-way.server';
import type { MatchRow, ThreeWayMatch } from '../checks/three-way';
import { call } from '../test/context';

/**
 * The final invoice of purchase order P118317 (workbook sheet PO, "Final Invoice" of 2019-07-08):
 * 946.83088 DMT, Ni 362.25749 t, Co 49,888.97 lb, against the delivery (946.809 DMT, Ni 362.208 t,
 * Co 49,898 lb) and the FA quality (Ni 38.26 %, Co 2.39 %, H2O 48.06 %).
 */
describe('three-way match of the final invoice', () => {
  let s: Setup;
  let chain: Specimen;
  let invoiceId: string;

  const match = () => get<ThreeWayMatch>(s, `/api/checks/invoices/${invoiceId}/three-way`);
  const row = (m: ThreeWayMatch, key: string): MatchRow => {
    const found = m.rows.find((r) => r.key === key);
    if (!found) throw new Error(`no row ${key}`);
    return found;
  };
  const setTolerance = async (value: number) => {
    const res = await call(
      s.t.app,
      s.t.env,
      'PUT',
      '/api/parameters/three_way_match_tolerance_pct',
      {
        cookie: s.cookie,
        body: { value },
      }
    );
    expect(res.status).toBe(200);
  };

  beforeEach(async () => {
    s = await setupApp();
    // the delivery as received: NDW 946,809 kg (1,893,618 kg NWW at 50 % water), Ni 362,208 kg, Co 22,633 kg
    chain = await createSpecimen(s, {
      lot: { nww: '1893618', h2oPct: '50', ni: '38.25566', co: '2.39049' },
    });
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '50', ni: '38.2557', co: '2.3905' });
    await addAnalysis(s, chain.lotId, 'qs_fa', { h2o: '48.06', ni: '38.26', co: '2.39' });
    invoiceId = await post(s, '/api/invoices', {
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
  });

  it('AC1: compares the final invoice with the contract, the delivery and the FA quality, field by field, with the deviation in %', async () => {
    const m = await match();
    expect(m.kind).toBe('final');
    expect(m.qualityStage).toBe('FA');
    // contract (call-off), delivery (lots) and invoice side by side
    expect(row(m, 'nww')).toMatchObject({
      contract: '1643.51852',
      delivery: '1893.618',
      invoice: '1822.932',
    });
    // the FA analysis (not the PA one) is what the assay is compared with
    expect(row(m, 'assay:Ni')).toMatchObject({
      analysis: '38.26',
      invoice: '38.26',
      deviationPct: '0.00000',
    });
    expect(row(m, 'assay:Co')).toMatchObject({ analysis: '2.39', invoice: '2.39', status: 'ok' });
    for (const r of m.rows.filter((x) => x.group === 'quantity' || x.group === 'quality')) {
      expect(r.deviationPct, r.key).toMatch(/^-?\d+\.\d{5}$/);
    }
    // contract terms: payable % and charges as on the contract
    expect(row(m, 'payable:Ni').status).toBe('ok');
    expect(row(m, 'charge:TC')).toMatchObject({ contract: '35', invoice: '35', status: 'ok' });
  });

  it('AC2: 946.83088 vs 946.809 DMT, Ni 362.25749 vs 362.208 t and Co 49,888.97 vs 49,898 lb are shown and pass at the 5% default (all below 0.03%)', async () => {
    const m = await match();
    expect(m.tolerancePct).toBe(5);
    const ndw = row(m, 'ndw');
    expect(ndw).toMatchObject({
      unit: 'mt',
      invoice: '946.83088',
      delivery: '946.809',
      expected: '946.809',
      status: 'ok',
    });
    const ni = row(m, 'contained:Ni');
    expect(ni).toMatchObject({ unit: 'mt', invoice: '362.25749', status: 'ok' });
    expect(Number(ni.expected)).toBeCloseTo(362.208, 2);
    const co = row(m, 'contained:Co');
    expect(co).toMatchObject({ unit: 'lb', invoice: '49888.97', status: 'ok' });
    expect(Number(co.expected)).toBeCloseTo(49898, 0);
    for (const r of [ndw, ni, co]) {
      expect(Math.abs(Number(r.deviationPct)), r.key).toBeLessThan(0.03);
    }
    expect(Number(ndw.deviationPct)).toBeCloseTo(0.0023, 4);
  });

  it('AC3: lowering the tolerance in Settings below those deviations highlights them', async () => {
    await setTolerance(0.01); // the lowest Settings accepts
    const m = await match();
    expect(m.tolerancePct).toBe(0.01);
    expect(row(m, 'contained:Ni').status).toBe('flagged'); // 0.0137 %
    expect(row(m, 'contained:Co').status).toBe('flagged'); // 0.018 %
    expect(row(m, 'ndw').status).toBe('ok'); // 0.0023 % is still below 0.01 %
  });

  it('AC3: below 0.0023 % all three are highlighted, exactly at a deviation is not', async () => {
    const tenant = {
      db: s.t.db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'admin' as const,
    };
    const tight = await threeWayMatch(tenant, invoiceId, { tolerancePct: 0.002 });
    for (const key of ['ndw', 'contained:Ni', 'contained:Co']) {
      expect(tight?.rows.find((r) => r.key === key)?.status, key).toBe('flagged');
    }
    // the weights of the invoice and the delivery differ by exactly 21.88 kg of 946,809: pass above it
    const loose = await threeWayMatch(tenant, invoiceId, { tolerancePct: 0.0024 });
    expect(loose?.rows.find((r) => r.key === 'ndw')?.status).toBe('ok');
  });

  it('AC3: back at the default tolerance nothing of the three is highlighted', async () => {
    await setTolerance(0.01);
    await setTolerance(5);
    const m = await match();
    for (const key of ['ndw', 'contained:Ni', 'contained:Co']) {
      expect(row(m, key).status, key).toBe('ok');
    }
  });

  it('a provisional analysis is never used for a final invoice, a final analysis never for a provisional one', async () => {
    const provisional = await post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      lines: [{ element: 'Ni', assayPct: '38.2557', payablePct: '70', metalPrice: '8015' }],
    });
    const m = await get<ThreeWayMatch>(s, `/api/checks/invoices/${provisional}/three-way`);
    expect(m.qualityStage).toBe('PA');
    expect(row(m, 'assay:Ni').analysis).toBe('38.2557');
  });
});
