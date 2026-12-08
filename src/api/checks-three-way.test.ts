import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAnalysis,
  createSpecimen,
  get,
  post,
  seedDecember2018Prices,
  setupApp,
  type Setup,
  type Specimen,
} from '../checks/test-support';
import type { ContractChecks } from '../checks/contract-checks';
import type { ThreeWayMatch } from '../checks/three-way';
import { matchGroups } from '../checks/three-way';
import { call } from '../test/context';
import type { TestDb } from '../test/db';

describe('three-way match: contract vs delivery vs invoice (provisional specimen)', () => {
  let s: Setup;
  let chain: Specimen;

  const provisional = (overrides: Record<string, unknown> = {}) =>
    post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2018-12-20',
      postingDate: '2018-12-20',
      lines: [
        { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
        { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
      ],
      ...overrides,
    });
  const match = (invoiceId: string) =>
    get<ThreeWayMatch>(s, `/api/checks/invoices/${invoiceId}/three-way`);
  const row = (m: ThreeWayMatch, key: string) => {
    const found = m.rows.find((r) => r.key === key);
    if (!found) throw new Error(`no row ${key}`);
    return found;
  };

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
    await seedDecember2018Prices(s.t.db as TestDb);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
  });

  it('AC1: shows quantity, quality, prices, payable %, charges and terms side by side', async () => {
    const m = await match(await provisional());
    const groups = new Set(m.rows.map((r) => r.group));
    for (const g of ['quantity', 'quality', 'prices', 'payable', 'charges', 'terms']) {
      expect(groups.has(g as never)).toBe(true);
    }
    expect(matchGroups.map((g) => g.id)).toEqual(
      expect.arrayContaining(['quantity', 'quality', 'prices', 'payable', 'charges', 'terms'])
    );
    // the three documents are side by side on the quantity row
    expect(row(m, 'nww')).toMatchObject({
      contract: '1643.51852',
      delivery: '1826.872',
      invoice: '1826.872',
    });
    expect(row(m, 'ndw')).toMatchObject({ delivery: '949.97344', invoice: '949.97344' });
    expect(row(m, 'assay:Ni')).toMatchObject({
      contract: '40', // the typical analysis: P118317 sets no min/max
      analysis: '38.7',
      invoice: '38.7',
    });
    expect(row(m, 'payable:Ni')).toMatchObject({ contract: '70', invoice: '70' });
    expect(row(m, 'charge:S&H')).toMatchObject({ contract: '80', invoice: '80' });
    expect(row(m, 'currency')).toMatchObject({ contract: 'USD', invoice: 'USD', status: 'ok' });
    expect(m.qualityStage).toBe('PA');
    // the specimen invoice agrees with everything
    expect(m.flagged).toBe(0);
    expect(m.notComparable).toBe(0);
  });

  it('AC2: recalculates the provisional invoice from the provisional QP (8,015 USD/t Ni, 13.83458 USD/lb Co)', async () => {
    const m = await match(await provisional());
    const ni = row(m, 'price:Ni');
    expect(ni).toMatchObject({ unit: 'USD/t', expected: '8015', invoice: '8015', status: 'ok' });
    expect(ni.expectedSource).toBe('Provisional QP 2018-12-03 to 2018-12-14');
    const co = row(m, 'price:Co');
    expect(co.unit).toBe('USD/lb');
    // 30.5 USD/kg is 13.8346 USD/lb (the workbook shows 13.83458: its lb factor is rounded differently)
    expect(Number(co.expected)).toBeCloseTo(13.83458, 4);
    expect(co.status).toBe('ok');
    // the recalculated amounts are the vendor's figures
    for (const key of [
      'amount:Ni',
      'amount:Co',
      'metalsTotal',
      'chargesTotal',
      'total',
      'amountDue',
    ]) {
      const r = row(m, key);
      expect(r.expected, key).toBe(r.invoice);
      expect(r.deviationPct, key).toBe('0.00000');
    }
    expect(row(m, 'amount:Ni').expected).toBe('2062642.66');
  });

  it('AC2: a vendor price that is not the QP price is compared with it', async () => {
    const m = await match(
      await provisional({
        lines: [
          { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8600' },
          { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
        ],
      })
    );
    const ni = row(m, 'price:Ni');
    expect(ni.expected).toBe('8015');
    expect(ni.invoice).toBe('8600');
    expect(ni.deviationPct).toBe('7.29881');
    expect(row(m, 'amount:Ni').status).toBe('flagged');
    expect(row(m, 'total').status).toBe('flagged');
  });

  it('AC2: without published QP prices the price and amounts have nothing to be compared with', async () => {
    await (s.t.db as TestDb).exec(
      "DELETE FROM prices WHERE price_date >= '2018-12-01' AND price_date <= '2018-12-31'"
    );
    const m = await match(await provisional());
    expect(row(m, 'price:Ni')).toMatchObject({
      status: 'not_comparable',
      expectedSource: 'No QP price published',
    });
    expect(row(m, 'total').status).toBe('not_comparable');
    expect(row(m, 'nww').status).toBe('ok');
    expect(m.notComparable).toBeGreaterThan(0);
  });

  it('AC3: every field shows its deviation in %; those above the 5% default are highlighted', async () => {
    const m = await match(
      await provisional({
        nww: '1826872',
        ndw: '1000000', // 5.27% above the 949,973.44 kg of the lots
        lines: [
          { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
          { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
        ],
      })
    );
    expect(m.tolerancePct).toBe(5);
    expect(row(m, 'ndw')).toMatchObject({ deviationPct: '5.26610', status: 'flagged' });
    expect(row(m, 'nww')).toMatchObject({ deviationPct: '0.00000', status: 'ok' });
    for (const r of m.rows) {
      if (r.group !== 'terms')
        expect(r.deviationPct === null || /^-?\d+\.\d{5}$/.test(r.deviationPct)).toBe(true);
    }
  });

  it('AC3: exactly at the tolerance is not highlighted, just above is', async () => {
    const id = await provisional({ nww: '1826872', ndw: '997472.112' }); // 5% above 949,973.44
    const exactly = await match(id);
    expect(row(exactly, 'ndw')).toMatchObject({ deviationPct: '5.00000', status: 'ok' });
    const above = await provisional({ nww: '1826872', ndw: '997472.113' });
    expect(row(await match(above), 'ndw').status).toBe('flagged');
  });

  it('AC3: the tolerance is the one in Settings, read when the match runs', async () => {
    const id = await provisional({ nww: '1826872', ndw: '970000' }); // 2.1% above
    expect(row(await match(id), 'ndw').status).toBe('ok');
    const put = await call(
      s.t.app,
      s.t.env,
      'PUT',
      '/api/parameters/three_way_match_tolerance_pct',
      {
        cookie: s.cookie,
        body: { value: 2 },
      }
    );
    expect(put.status).toBe(200);
    const m = await match(id);
    expect(m.tolerancePct).toBe(2);
    expect(row(m, 'ndw').status).toBe('flagged');
  });

  it('AC1: the contract overview read carries the match of each invoice', async () => {
    const id = await provisional();
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    expect(checks.matches.map((m) => m.invoiceId)).toEqual([id]);
  });

  it('a charge or fixed cost that is not on the contract is flagged', async () => {
    const id = await provisional({
      charges: [
        { code: 'S&H', amountPerWmt: '80' },
        { code: 'TC', amountPerWmt: '35' },
        { code: 'INS', amountPerWmt: '4' },
      ],
      fixedCosts: '2500',
    });
    const m = await match(id);
    expect(row(m, 'charge:INS')).toMatchObject({ contract: null, invoice: '4', status: 'flagged' });
    expect(row(m, 'fixedCosts')).toMatchObject({ invoice: '2500', status: 'flagged' });
  });

  it('a currency that is not the contract currency is flagged', async () => {
    const id = await provisional({ currency: 'EUR' });
    const m = await match(id);
    expect(row(m, 'currency')).toMatchObject({
      contract: 'USD',
      invoice: 'EUR',
      status: 'flagged',
    });
    expect(row(m, 'price:Ni').status).toBe('not_comparable');
  });

  it('answers 404 for an unknown invoice', async () => {
    const res = await call(s.t.app, s.t.env, 'GET', '/api/checks/invoices/nope/three-way', {
      cookie: s.cookie,
    });
    expect(res.status).toBe(404);
  });
});
