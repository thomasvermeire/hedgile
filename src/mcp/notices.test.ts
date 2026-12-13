import { beforeEach, describe, expect, it } from 'vitest';
import { setupAppWith } from '../checks/test-support';
import { createFakeLaimonId } from '../test/laimon-id';
import { harnessOn, type McpHarness } from './test-support';

/** A Claude tool call that succeeds but leaves something unfinished says what, and why (src/notices). */
describe('notices in Claude tool results', () => {
  let h: McpHarness;
  let token: string;

  beforeEach(async () => {
    const provider = await createFakeLaimonId();
    const s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
    await s.t.db.execute("UPDATE users SET issuer = $1 WHERE id = 'u1'", [provider.issuer]);
    h = harnessOn(s.t, provider);
    token = await h.token('u1');
  });

  const createContract = (quality: Array<Record<string, string>>) =>
    h.callTool<{ id: string; notices?: Array<{ title: string; cause: string }> }>(
      token,
      'create_contract',
      {
        contract: {
          direction: 'purchase',
          partnerId: 'bp_glencore',
          startDate: '2018-11-18',
          endDate: '2019-12-31',
          currency: 'USD',
          deliveryDate: '2018-12-13',
          postingDate: '2018-11-18',
          items: [
            {
              materialId: 'mat_m0001',
              quantity: '1000',
              unit: 'mt',
              quality,
              pricing: [
                {
                  metalReferenceId: 'ref_mb_co_mbll',
                  payablePct: '46',
                  qpRule: 'fixed_month',
                  qpMonth: '2018-12',
                },
              ],
            },
          ],
        },
      }
    );

  it('names the pricing line that was not built and its cause', async () => {
    const result = await createContract([
      { element: 'H2O', percentage: '46', basis: 'NWW' },
      { element: 'Ni', percentage: '40', basis: 'NDW' },
    ]);
    expect(result.isError).toBe(false);
    expect(result.data.notices).toContainEqual(
      expect.objectContaining({
        title: 'Cobalt final pricing line not built',
        cause: 'The item has no Co in its quality',
      })
    );
    expect(result.text).toContain('Done, but not everything was finished');
  });

  it('a call that finishes everything carries no notices', async () => {
    const result = await createContract([
      { element: 'H2O', percentage: '46', basis: 'NWW' },
      { element: 'Co', percentage: '4', basis: 'NDW' },
    ]);
    expect(result.isError).toBe(false);
    expect(result.data.notices).toBeUndefined();
  });
});
