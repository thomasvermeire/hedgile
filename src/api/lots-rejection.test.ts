import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleChain, json, sampleContract, type Setup } from '../contracts/test-support';
import type { LotPenalty } from '../contracts/rejection';
import type { Lot } from '../deliveries/deliveries';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

/** As 0.20 % free, 3.00 per 0.10 %, rejection above 0.50 %. */
const as = {
  elements: 'As',
  unit: 'pct',
  freeLimit: '0.20',
  step: '0.10',
  ratePerStep: '3.00',
  rejectionLimit: '0.50',
};

describe('lots API: rejection warning and decision (a member, not an admin)', () => {
  let s: Setup;
  let lotId: string;
  const send = (method: string, path: string, body?: unknown) =>
    call(s.t.app, s.t.env, method, path, { cookie: s.cookie, body });

  beforeEach(async () => {
    const t = await testApp();
    await seedOrgWithUser(t.db as TestDb, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'member@x.test',
      role: 'user',
    });
    await runSqlFile(t.db as TestDb, 'db/reset-demo.sql');
    s = { t, cookie: await signedInCookie(t.env, 'u1', 'org_hedgile') };
    const chain = await createSampleChain(s);
    lotId = chain.lotId;
    const saved = await send(
      'PUT',
      `/api/contracts/${chain.contractId}`,
      sampleContract({ penalties: [as] })
    );
    expect(saved.status).toBe(200);
    const analysed = await send('POST', '/api/analyses', {
      lotId,
      stageId: 'qs_pa',
      analysisDate: '2019-03-10',
      postingDate: '2019-03-10',
      elements: [
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'As', percentage: '0.75', basis: 'NDW' },
      ],
    });
    expect(analysed.status).toBe(201);
  });

  it('AC1 GET /api/lots/:id/penalty gives the warning of the applied stage', async () => {
    const { penalty } = await json<{ penalty: LotPenalty | null }>(
      await send('GET', `/api/lots/${lotId}/penalty`)
    );
    expect(penalty?.source.rejectionWarning).toMatchObject({
      stage: 'provisional',
      lines: [{ elements: 'As', assay: '0.75', rejectionLimit: '0.5' }],
    });
    expect((await send('GET', '/api/lots/lot_nope/penalty')).status).toBe(404);
  });

  it('AC2 a member records the decision under their own name; a bad body is a 400 per field', async () => {
    const bad = await send('POST', `/api/lots/${lotId}/rejection-decision`, {
      decision: 'reject',
      extraCosts: '10',
      postingDate: '2019-03-15',
    });
    expect(bad.status).toBe(400);
    const ok = await send('POST', `/api/lots/${lotId}/rejection-decision`, {
      decision: 'accept',
      extraCosts: '750',
      note: 'Accepted at the contract rate',
      postingDate: '2019-03-15',
    });
    expect(ok.status).toBe(200);
    const { penalty } = await json<{ penalty: LotPenalty | null }>(ok);
    expect(penalty?.source.decision).toMatchObject({
      decision: 'accept',
      extraCosts: '750.00',
      decidedBy: 'u1',
      postingDate: '2019-03-15',
    });
    const lot = await json<Lot>(await send('GET', `/api/lots/${lotId}`));
    expect(lot.rejection?.note).toBe('Accepted at the contract rate');
  });
});
