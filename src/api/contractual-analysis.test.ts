import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail } from '../contracts/contracts';
import type { ContractChecks } from '../checks/contract-checks.server';
import {
  addAnalysis,
  createSpecimen,
  get,
  illustrativeLimits,
  setupApp,
  type Setup,
} from '../checks/test-support';
import { call } from '../test/context';

const body = (quality: unknown) => ({
  direction: 'purchase',
  partnerId: 'bp_glencore',
  startDate: '2019-01-01',
  endDate: '2019-12-31',
  currency: 'USD',
  postingDate: '2019-01-01',
  items: [{ materialId: 'mat_m0001', quantity: '10', unit: 'mt', quality }],
});

describe('Contractual analysis on the contract', () => {
  let s: Setup;
  const send = (method: 'POST' | 'PUT', path: string, b: unknown) =>
    call(s.t.app, s.t.env, method, path, { cookie: s.cookie, body: b });

  beforeEach(async () => {
    s = await setupApp();
  });

  it('AC2: a contract holds one Contractual analysis (min and max per element, moisture included) entered through the contract input', async () => {
    const res = await send(
      'POST',
      '/api/contracts',
      body([
        { element: 'H2O', percentage: '46', basis: 'NWW', maxPct: '50' },
        { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: '42' },
      ])
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const contract = await get<ContractDetail>(s, `/api/contracts/${id}`);
    expect(contract.items[0]?.quality).toEqual([
      {
        element: 'H2O',
        percentage: '46',
        basis: 'NWW',
        minPct: null,
        maxPct: '50',
        contractualPct: null,
      },
      {
        element: 'Ni',
        percentage: '40',
        basis: 'NDW',
        minPct: '38',
        maxPct: '42',
        contractualPct: null,
      },
    ]);
  });

  it('AC2: a second line for the same element is refused, saving again replaces the analysis', async () => {
    const twice = await send(
      'POST',
      '/api/contracts',
      body([
        { element: 'H2O', percentage: '46', basis: 'NWW', maxPct: '50' },
        { element: 'H2O', percentage: '46', basis: 'NWW', maxPct: '48' },
      ])
    );
    expect(twice.status).toBe(400);
    const created = await send(
      'POST',
      '/api/contracts',
      body([{ element: 'H2O', percentage: '46', basis: 'NWW', maxPct: '50' }])
    );
    const { id } = (await created.json()) as { id: string };
    const replaced = await send(
      'PUT',
      `/api/contracts/${id}`,
      body([{ element: 'H2O', percentage: '46', basis: 'NWW', maxPct: '48' }])
    );
    expect(replaced.status).toBe(200);
    const contract = await get<ContractDetail>(s, `/api/contracts/${id}`);
    expect(contract.items[0]?.quality).toEqual([
      {
        element: 'H2O',
        percentage: '46',
        basis: 'NWW',
        minPct: null,
        maxPct: '48',
        contractualPct: null,
      },
    ]);
  });

  it('AC2: a moisture limit on the dry basis is refused', async () => {
    const res = await send(
      'POST',
      '/api/contracts',
      body([{ element: 'H2O', percentage: '46', basis: 'NDW', maxPct: '50' }])
    );
    expect(res.status).toBe(400);
  });

  it('AC3: the lot quality check reads its limits from the Contractual analysis, a moisture limit flags the lot', async () => {
    const chain = await createSpecimen(s, { quality: illustrativeLimits });
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '52', ni: '39', co: '2.5' });
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    const lot = checks.spec.lots[0];
    expect(lot?.lines.find((l) => l.element === 'H2O')).toMatchObject({
      minPct: '40',
      maxPct: '50',
      actualPct: '52',
      status: 'above_max',
    });
    expect(lot?.withinSpec).toBe(false);
  });

  it('AC3: a moisture limit is checked against the lot H2O % when the analysis does not state moisture', async () => {
    const chain = await createSpecimen(s, {
      quality: illustrativeLimits,
      lot: { nww: '1826872', h2oPct: '52', ni: '38.7', co: '2.5' },
    });
    await call(s.t.app, s.t.env, 'POST', '/api/analyses', {
      cookie: s.cookie,
      body: {
        lotId: chain.lotId,
        stageId: 'qs_pa',
        analysisDate: '2018-12-20',
        postingDate: '2018-12-20',
        elements: [
          { element: 'Ni', percentage: '39', basis: 'NDW' },
          { element: 'Co', percentage: '2.5', basis: 'NDW' },
        ],
      },
    });
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    expect(checks.spec.lots[0]?.lines.find((l) => l.element === 'H2O')).toMatchObject({
      actualPct: '52',
      status: 'above_max',
    });
  });

  it('AC3: a contract without a Contractual analysis still says no limit', async () => {
    const chain = await createSpecimen(s);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '52', ni: '39', co: '2.5' });
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    expect(checks.spec.lots[0]?.lines.every((l) => l.status === 'no_limit')).toBe(true);
    expect(checks.spec.outOfSpecLots).toBe(0);
  });
});
