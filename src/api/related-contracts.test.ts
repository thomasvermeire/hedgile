import { beforeEach, describe, expect, it } from 'vitest';
import type { RelatedContract } from '../master-data/related-contracts';
import { createSampleContract, json, setupApp, type Setup } from '../contracts/test-support';
import { call } from '../test/context';

describe('contracts of a partner and of a material', () => {
  let s: Setup;
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  beforeEach(async () => {
    s = await setupApp();
  });

  it("GET /api/partners/:id/contracts lists the partner's contracts with quantity and delivered", async () => {
    await createSampleContract(s);
    const res = await get('/api/partners/bp_glencore/contracts');
    expect(res.status).toBe(200);
    const { contracts } = await json<{ contracts: RelatedContract[] }>(res);
    expect(contracts).toHaveLength(1);
    expect(contracts[0]).toMatchObject({
      number: 'PC000001',
      direction: 'purchase',
      status: 'open',
      partnerName: 'Glencore International AG',
      quantity: '5,000 mt',
      delivered: '0 mt',
      startDate: '2019-01-01',
      endDate: '2019-12-31',
    });
    // an unknown partner is a 404
    expect((await get('/api/partners/bp_unknown/contracts')).status).toBe(404);
  });

  it('GET /api/materials/:id/contracts lists the contracts that use the material', async () => {
    await createSampleContract(s);
    const { contracts } = await json<{ contracts: RelatedContract[] }>(
      await get('/api/materials/mat_m0001/contracts')
    );
    expect(contracts.map((c) => c.number)).toEqual(['PC000001']);
    expect(contracts[0]?.materials).toHaveLength(1);
    expect((await get('/api/materials/mat_unknown/contracts')).status).toBe(404);
  });
});
