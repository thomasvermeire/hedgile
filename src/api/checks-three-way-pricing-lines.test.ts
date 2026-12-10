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
import type { MatchRow, ThreeWayMatch } from '../checks/three-way';
import { call } from '../test/context';
import type { TestDb } from '../test/db';

/**
 * Provisional and final pricing lines in the three-way match of the specimen P118317. The final Ni line
 * is the first 10 LME days of M+1; the provisional invoice applies the same rule to the delivery month
 * (December 2018) unless the contract has a provisional line for the metal.
 */
describe('three-way match uses the provisional line for provisional invoices, the final line for final ones', () => {
  let s: Setup;
  let chain: Specimen;
  const db = () => s.t.db as TestDb;

  const row = (m: ThreeWayMatch, key: string): MatchRow => {
    const found = m.rows.find((r) => r.key === key);
    if (!found) throw new Error(`no row ${key}`);
    return found;
  };
  const invoice = (kind: 'provisional' | 'final') =>
    post(s, '/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind,
      invoiceDate: kind === 'final' ? '2019-02-20' : '2018-12-20',
      postingDate: kind === 'final' ? '2019-02-20' : '2018-12-20',
      lines: [
        { element: 'Ni', assayPct: '38.7', payablePct: '70', metalPrice: '8015' },
        { element: 'Co', assayPct: '2.5', payablePct: '46', metalPrice: '30500' },
      ],
    });
  const match = (invoiceId: string) =>
    get<ThreeWayMatch>(s, `/api/checks/invoices/${invoiceId}/three-way`);

  /** Adds the provisional Ni line (first LME day of December) to the specimen contract. */
  const addProvisionalNickel = async () => {
    const contract = await get<{ items: Record<string, unknown>[] } & Record<string, unknown>>(
      s,
      `/api/contracts/${chain.contractId}`
    );
    const item = contract.items[0] as { pricing: Record<string, unknown>[] } & Record<
      string,
      unknown
    >;
    const body = {
      ...contract,
      postingDate: '2018-11-18',
      items: [
        {
          ...item,
          pricing: [
            ...item.pricing,
            {
              kind: 'provisional',
              metalReferenceId: 'ref_lme_ni_cash',
              payablePct: '70',
              qpRule: 'first_n_business_days',
              qpN: 1,
              qpOffset: 0,
              quantity: '355000',
              unit: 'kg',
            },
          ],
        },
      ],
    };
    const res = await call(s.t.app, s.t.env, 'PUT', `/api/contracts/${chain.contractId}`, {
      cookie: s.cookie,
      body,
    });
    expect(res.status, await res.clone().text()).toBe(200);
  };

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
    await seedDecember2018Prices(db());
    // 3 December is the first LME day: make it differ from the other nine (8.015 USD/kg).
    await db().exec(
      "UPDATE prices SET value = 9 WHERE metal_reference_id = 'ref_lme_ni_cash' AND price_date = '2018-12-03'"
    );
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
  });

  it('AC4 without a provisional line the provisional invoice recalculates with its final line (as before)', async () => {
    const m = await match(await invoice('provisional'));
    const ni = row(m, 'price:Ni');
    // the final line's rule on December itself: (9 + 9 x 8.015) / 10 = 8.1135 USD/kg
    expect(ni.expected).toBe('8113.5');
    expect(ni.expectedSource).toBe('Provisional QP 2018-12-03 to 2018-12-14');
    expect(ni.contract).toBe('First 10 business days of M+1');
  });

  it('AC4 with a provisional line the provisional invoice recalculates with that line', async () => {
    await addProvisionalNickel();
    const m = await match(await invoice('provisional'));
    const ni = row(m, 'price:Ni');
    // the provisional line: the first LME day of December, 9 USD/kg
    expect(ni.expected).toBe('9000');
    expect(ni.contract).toBe('First 1 business days of M');
    expect(ni.expectedSource).toBe('Provisional line QP 2018-12-03 to 2018-12-03');
    // Cobalt has no provisional line: its final line stands in, as before
    expect(Number(row(m, 'price:Co').expected)).toBeCloseTo(13.8346, 3);
  });

  it('AC6 the final invoice uses the final line even when the metal has a provisional one', async () => {
    const january = ['02', '03', '04', '07', '08', '09', '10', '11', '14', '15'];
    await db().exec(`
      INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date) VALUES
      ${january.map((d) => `('jan_ni_${d}', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-${d}', 11, 'manual', '2019-01-${d}')`).join(',\n')};
    `);
    const without = row(await match(await invoice('final')), 'price:Ni');
    await addProvisionalNickel();
    const withProvisional = row(await match(await invoice('final')), 'price:Ni');
    expect(withProvisional.expected).toBe('11000');
    expect(withProvisional.contract).toBe('First 10 business days of M+1');
    expect(withProvisional.expected).toBe(without.expected);
    expect(withProvisional.expectedSource).toBe(without.expectedSource);
  });
});
