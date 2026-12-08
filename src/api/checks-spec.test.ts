import { beforeEach, describe, expect, it } from 'vitest';
import { call } from '../test/context';
import type { ContractChecks } from '../checks/contract-checks.server';
import {
  addAnalysis,
  createSpecimen,
  get,
  illustrativeLimits,
  post,
  setupApp,
  type Setup,
  type Specimen,
} from '../checks/test-support';

describe('lot analysis against the contract quality limits', () => {
  let s: Setup;
  let chain: Specimen;

  // Illustrative limits: P118317 itself carries only its typical analysis (see the next block).
  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s, { quality: illustrativeLimits });
  });

  const lotCheck = async () => {
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    const lot = checks.spec.lots[0];
    if (!lot) throw new Error('no lot');
    return { checks, lot };
  };

  it('AC1: every element of the contract quality table is compared with its min and max', async () => {
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    const { lot } = await lotCheck();
    expect(lot.stageCode).toBe('PA');
    expect(lot.lines.map((l) => l.element)).toEqual(['H2O', 'Ni', 'Co']);
    expect(lot.lines).toEqual([
      expect.objectContaining({ element: 'H2O', minPct: '40', maxPct: '50', actualPct: '48' }),
      expect.objectContaining({ element: 'Ni', minPct: '38', maxPct: '42', actualPct: '38.7' }),
      expect.objectContaining({ element: 'Co', minPct: '2', maxPct: '5', actualPct: '2.5' }),
    ]);
  });

  it('AC1: the quality compared is the active one (FA over PA over TA)', async () => {
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    await addAnalysis(s, chain.lotId, 'qs_fa', { h2o: '48.06', ni: '38.26', co: '2.39' });
    const { lot } = await lotCheck();
    expect(lot.stageCode).toBe('FA');
    expect(lot.lines.find((l) => l.element === 'Ni')?.actualPct).toBe('38.26');
  });

  it('AC2: a lot inside the limits is within spec, nothing is highlighted', async () => {
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    const { checks, lot } = await lotCheck();
    expect(lot.lines.every((l) => l.status === 'within')).toBe(true);
    expect(lot.withinSpec).toBe(true);
    expect(checks.spec.outOfSpecLots).toBe(0);
  });

  it('AC2: a value outside the limits is marked below or above', async () => {
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '52', ni: '37.5', co: '2.5' });
    const { checks, lot } = await lotCheck();
    expect(lot.lines.map((l) => [l.element, l.status])).toEqual([
      ['H2O', 'above_max'],
      ['Ni', 'below_min'],
      ['Co', 'within'],
    ]);
    expect(lot.withinSpec).toBe(false);
    expect(checks.spec.outOfSpecLots).toBe(1);
  });

  it('a contract element the analysis lacks is reported as not analysed', async () => {
    await post(s, '/api/analyses', {
      lotId: chain.lotId,
      stageId: 'qs_pa',
      analysisDate: '2018-12-20',
      postingDate: '2018-12-20',
      elements: [
        { element: 'Ni', percentage: '39', basis: 'NDW' },
        { element: 'H2O', percentage: '48', basis: 'NWW' },
      ],
    });
    const { lot } = await lotCheck();
    expect(lot.lines.find((l) => l.element === 'Co')?.status).toBe('not_analysed');
  });
});

describe('P118317: the typical analysis, no limits', () => {
  it('AC2: in this case all lots are within spec: P118317 sets no limits, so nothing is highlighted', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s);
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    const lot = checks.spec.lots[0];
    expect(lot?.lines.map((l) => [l.element, l.minPct, l.maxPct, l.status])).toEqual([
      ['H2O', null, null, 'no_limit'],
      ['Ni', null, null, 'no_limit'],
      ['Co', null, null, 'no_limit'],
    ]);
    expect(lot?.withinSpec).toBe(true);
    expect(checks.spec.outOfSpecLots).toBe(0);
  });
});

describe('contract quality limits', () => {
  it('AC1: limits are saved with the contract and validated (the maximum cannot be below the minimum)', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: illustrativeLimits });
    const detail = await get<{
      items: { quality: { element: string; minPct: string | null; maxPct: string | null }[] }[];
    }>(s, `/api/contracts/${chain.contractId}`);
    const ni = detail.items[0]?.quality.find((q) => q.element === 'Ni');
    expect(ni).toMatchObject({ minPct: '38', maxPct: '42' });
    const res = await call(s.t.app, s.t.env, 'POST', '/api/contracts', {
      cookie: s.cookie,
      body: {
        direction: 'purchase',
        partnerId: 'bp_glencore',
        startDate: '2019-01-01',
        endDate: '2019-12-31',
        currency: 'USD',
        postingDate: '2019-01-01',
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '10',
            unit: 'mt',
            quality: [
              { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '43', maxPct: '42' },
            ],
          },
        ],
      },
    });
    expect(res.status).toBe(400);
  });
});
