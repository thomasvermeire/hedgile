import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail, ContractItem, PricingLine } from '../contracts/contracts';
import {
  createSampleContract,
  json,
  sampleContract,
  setupApp,
  type Setup,
} from '../contracts/test-support';
import { call } from '../test/context';

describe('/api/contracts', () => {
  let s: Setup;
  const post = (body: unknown) =>
    call(s.t.app, s.t.env, 'POST', '/api/contracts', { cookie: s.cookie, body });

  beforeEach(async () => {
    s = await setupApp();
  });

  it('AC1 stores partner, dates, material, quantity with tolerance, quality, charges, limits, costs, QP rule and provisional %', async () => {
    const id = await createSampleContract(s);
    const res = await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}`, { cookie: s.cookie });
    const contract = await json<ContractDetail>(res);
    expect(contract).toMatchObject({
      number: 'PC000001',
      direction: 'purchase',
      partnerId: 'bp_glencore',
      partnerName: 'Glencore International AG',
      startDate: '2019-01-01',
      endDate: '2019-12-31',
      currency: 'USD',
      provisionalPct: '90',
      fixedCosts: '1500',
      freightReimbursement: '250',
      spotExchangeRate: '1',
      deliveryDate: '2019-02-15',
    });
    // no basis given: per WMT in the contract currency, deducted
    const shDefaults = { unitBasis: 'wmt', direction: 'deduct', element: null, currency: 'USD' };
    expect(contract.charges).toEqual([
      { ...shDefaults, code: 'S&H', description: 'Shipping and handling', amountPerWmt: '80' },
      { ...shDefaults, code: 'TC', description: 'Treatment charge', amountPerWmt: '35' },
    ]);
    expect(contract.containerLimits).toEqual([
      { containerType: 'QNVU/RNOU', maxWmt: '80' },
      { containerType: 'Half height', maxWmt: '90' },
    ]);
    const [item] = contract.items;
    expect(item).toMatchObject({
      materialId: 'mat_m0001',
      quantity: '5000',
      unit: 'mt',
      tolerancePct: '10',
      qualitySpec: 'Ni 40% min on dry weight',
    });
    // quality defaults to the material's typical analysis
    expect(item?.quality).toEqual([
      {
        element: 'H2O',
        percentage: '46',
        basis: 'NWW',
        minPct: null,
        maxPct: null,
        contractualPct: null,
      },
      {
        element: 'Ni',
        percentage: '40',
        basis: 'NDW',
        minPct: null,
        maxPct: null,
        contractualPct: null,
      },
      {
        element: 'Co',
        percentage: '4',
        basis: 'NDW',
        minPct: null,
        maxPct: null,
        contractualPct: null,
      },
    ]);
    expect(item?.pricing).toMatchObject([
      {
        metal: 'Nickel',
        payablePct: '75',
        qpRule: 'first_n_business_days',
        qpN: 10,
        qpOffset: 1,
        quantity: '5000',
        unit: 'mt',
      },
      { payablePct: '65', qpRule: 'fixed_month', qpMonth: '2019-03', quantity: '4000' },
    ]);
  });

  it('AC1 numbers sales contracts separately and takes a customer, listing by direction', async () => {
    await createSampleContract(s);
    const res = await post(sampleContract({ direction: 'sales', partnerId: 'bp_traxys_fe' }));
    expect(res.status).toBe(201);
    const list = await json<{ contracts: { number: string }[] }>(
      await call(s.t.app, s.t.env, 'GET', '/api/contracts?direction=sales', { cookie: s.cookie })
    );
    expect(list.contracts.map((c) => c.number)).toEqual(['SC000001']);
    const all = await json<{ contracts: unknown[] }>(
      await call(s.t.app, s.t.env, 'GET', '/api/contracts', { cookie: s.cookie })
    );
    expect(all.contracts).toHaveLength(2);
  });

  it('AC1 refuses a wrong partner role, unknown material or reference, bad dates and QP terms', async () => {
    expect((await post(sampleContract({ partnerId: 'bp_traxys_fe' }))).status).toBe(400);
    expect((await post(sampleContract({ partnerId: 'bp_nope' }))).status).toBe(400);
    const bad = (item: Record<string, unknown>) =>
      post(sampleContract({ items: [{ ...(sampleContract().items as object[])[0], ...item }] }));
    expect((await bad({ materialId: 'mat_nope' })).status).toBe(400);
    expect((await bad({ quantity: '0' })).status).toBe(400);
    expect(
      (
        await bad({
          pricing: [{ metalReferenceId: 'ref_nope', payablePct: '75', qpRule: 'spot' }],
        })
      ).status
    ).toBe(400);
    expect(
      (
        await bad({
          pricing: [
            {
              metalReferenceId: 'ref_lme_ni_cash',
              payablePct: '75',
              qpRule: 'first_n_business_days',
            },
          ],
        })
      ).status
    ).toBe(400);
    expect(
      (
        await bad({
          pricing: [{ metalReferenceId: 'ref_lme_ni_cash', payablePct: '101', qpRule: 'spot' }],
        })
      ).status
    ).toBe(400);
    expect((await post(sampleContract({ endDate: '2018-12-31' }))).status).toBe(400);
    expect((await post(sampleContract({ currency: 'XXX' }))).status).toBe(400);
    expect((await post(sampleContract({ items: [] }))).status).toBe(400);
    expect((await post(sampleContract({ postingDate: '2999-01-01' }))).status).toBe(400);
    expect(
      (await call(s.t.app, s.t.env, 'GET', '/api/contracts/con_nope', { cookie: s.cookie })).status
    ).toBe(404);
  });

  it('AC2 saving a contract creates a pricing line per pricing condition', async () => {
    const id = await createSampleContract(s);
    const { pricingLines } = await json<{ pricingLines: PricingLine[] }>(
      await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}/pricing-lines`, {
        cookie: s.cookie,
      })
    );
    // a provisional and a final line per metal
    expect(pricingLines).toHaveLength(4);
    expect(pricingLines.filter((l) => l.kind === 'provisional')).toHaveLength(2);
    expect(pricingLines.filter((l) => l.kind === 'final')).toMatchObject([
      {
        metal: 'Nickel',
        referenceName: 'LME Nickel Cash Settlement',
        payablePct: '75',
        qpRule: 'first_n_business_days',
        qpN: 10,
        qpOffset: 1,
        quantity: '5000',
        unit: 'mt',
        status: 'open',
      },
      { metal: 'Cobalt', qpRule: 'fixed_month', qpMonth: '2019-03', quantity: '4000' },
    ]);
  });

  it('AC2 saving again keeps the id of a pricing line whose metal stays and drops the others', async () => {
    const id = await createSampleContract(s);
    const lines = async () =>
      (
        await json<{ pricingLines: PricingLine[] }>(
          await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}/pricing-lines`, {
            cookie: s.cookie,
          })
        )
      ).pricingLines.filter((l) => l.kind === 'final');
    const before = await lines();
    const body = sampleContract();
    const item = (body.items as Record<string, unknown>[])[0] as Record<string, unknown>;
    item.pricing = [
      {
        metalReferenceId: 'ref_lme_ni_cash',
        payablePct: '80',
        qpRule: 'month_average',
        qpOffset: 0,
      },
    ];
    const saved = await call(s.t.app, s.t.env, 'PUT', `/api/contracts/${id}`, {
      cookie: s.cookie,
      body,
    });
    expect(saved.status).toBe(200);
    const after = await lines();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ payablePct: '80', qpRule: 'month_average' });
    expect(after[0]?.id).toBe(before.find((l) => l.metal === 'Nickel')?.id);
  });

  it('AC2 refuses to change the direction or edit a contract that does not exist', async () => {
    const id = await createSampleContract(s);
    expect(
      (
        await call(s.t.app, s.t.env, 'PUT', `/api/contracts/${id}`, {
          cookie: s.cookie,
          body: sampleContract({ direction: 'sales', partnerId: 'bp_traxys_fe' }),
        })
      ).status
    ).toBe(400);
    expect(
      (
        await call(s.t.app, s.t.env, 'PUT', '/api/contracts/con_nope', {
          cookie: s.cookie,
          body: sampleContract(),
        })
      ).status
    ).toBe(404);
  });

  it('AC2 the items read exposes metal reference, QP rule, payable %, quantity and unit', async () => {
    const id = await createSampleContract(s);
    const { items } = await json<{ items: ContractItem[] }>(
      await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}/items`, { cookie: s.cookie })
    );
    expect(items[0]?.pricing[0]).toMatchObject({
      metalReferenceId: 'ref_lme_ni_cash',
      qpRule: 'first_n_business_days',
      payablePct: '75',
      quantity: '5000',
      unit: 'mt',
    });
  });

  it('AC2 records provenance for the pricing line quantity', async () => {
    const id = await createSampleContract(s);
    const { pricingLines } = await json<{ pricingLines: PricingLine[] }>(
      await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}/pricing-lines`, {
        cookie: s.cookie,
      })
    );
    const line = pricingLines[0];
    const res = await call(
      s.t.app,
      s.t.env,
      'GET',
      `/api/provenance?objectType=pricing_line&objectId=${line?.id}&field=quantity`,
      { cookie: s.cookie }
    );
    expect(await json<{ latest: { trigger: string } }>(res)).toMatchObject({
      latest: { trigger: 'pricing_conditions', value: '5000' },
    });
  });

  it('AC4 a contract with one pricing row and no charges or container limits is accepted', async () => {
    const sample = sampleContract() as { items: { pricing: unknown[] }[] };
    const item = { ...sample.items[0]!, pricing: [sample.items[0]!.pricing[0]] };
    const res = await post(sampleContract({ charges: [], containerLimits: [], items: [item] }));
    expect(res.status).toBe(201);
    const { id } = await json<{ id: string }>(res);
    const contract = await json<ContractDetail>(
      await call(s.t.app, s.t.env, 'GET', `/api/contracts/${id}`, { cookie: s.cookie })
    );
    expect(contract.charges).toEqual([]);
    expect(contract.containerLimits).toEqual([]);
    expect(contract.items[0]?.pricing).toHaveLength(1);
  });

  it('AC4 a pricing row without a reference is refused with the field named, so the form can mark its tab', async () => {
    const sample = sampleContract() as { items: { pricing: unknown[] }[] };
    const item = {
      ...sample.items[0]!,
      pricing: [{ metalReferenceId: '', payablePct: '75', qpRule: 'spot' }],
    };
    const res = await post(sampleContract({ items: [item] }));
    expect(res.status).toBe(400);
    const body = await json<{ issues: Record<string, string> }>(res);
    expect(Object.keys(body.issues)).toContain('items.0.pricing.0.metalReferenceId');
  });

  it('AC1 the list carries the materials of each contract for the material filter', async () => {
    await createSampleContract(s);
    const { contracts } = await json<{
      contracts: { materials: { id: string; code: string }[] }[];
    }>(
      await call(s.t.app, s.t.env, 'GET', '/api/contracts?direction=purchase', {
        cookie: s.cookie,
      })
    );
    expect(contracts[0]?.materials).toEqual([
      expect.objectContaining({ id: 'mat_m0001', code: 'M-0001' }),
    ]);
  });
});
