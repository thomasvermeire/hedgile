import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSampleChain,
  json,
  setupApp,
  type SampleChain,
  type Setup,
} from '../contracts/test-support';
import type { ActiveQuality, Analysis, Certificate, InspectionLot } from '../quality/analysis';
import { activeStageCode } from '../quality/analysis';
import { call } from '../test/context';

describe('inspection lots, analyses and certificates', () => {
  let s: Setup;
  let chain: SampleChain;
  const post = (path: string, body: unknown) =>
    call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  const analysisBody = (stageId: string, ni: string, overrides: Record<string, unknown> = {}) => ({
    lotId: chain.lotId,
    stageId,
    analysisDate: '2019-03-10',
    elements: [
      { element: 'H2O', percentage: '46', basis: 'NWW' },
      { element: 'Ni', percentage: ni, basis: 'NDW' },
      { element: 'Co', percentage: '4', basis: 'NDW' },
    ],
    ...overrides,
  });
  async function activeQuality(): Promise<ActiveQuality> {
    return json<ActiveQuality>(await get(`/api/lots/${chain.lotId}/active-quality`));
  }
  async function inspectionLot(): Promise<string> {
    const res = await post('/api/inspection-lots', {
      deliveryId: chain.deliveryId,
      lotId: chain.lotId,
      inspector: 'Alex Stewart',
      inspectionDate: '2019-03-08',
    });
    expect(res.status).toBe(201);
    return (await json<{ id: string }>(res)).id;
  }

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSampleChain(s);
  });

  it('AC1 stores an analysis per lot and stage with all its elements', async () => {
    const inspection = await inspectionLot();
    const res = await post(
      '/api/analyses',
      analysisBody('qs_pa', '38.5', { inspectionLotId: inspection })
    );
    expect(res.status).toBe(201);
    const { id } = await json<{ id: string }>(res);
    expect(await json<Analysis>(await get(`/api/analyses/${id}`))).toMatchObject({
      lotId: chain.lotId,
      stageCode: 'PA',
      inspectionLotId: inspection,
      analysisDate: '2019-03-10',
      elements: [
        { element: 'H2O', percentage: '46', basis: 'NWW' },
        { element: 'Ni', percentage: '38.5', basis: 'NDW' },
        { element: 'Co', percentage: '4', basis: 'NDW' },
      ],
    });
    await post('/api/analyses', analysisBody('qs_fa', '39'));
    const list = await json<{ analyses: Analysis[] }>(
      await get(`/api/analyses?lotId=${chain.lotId}`)
    );
    expect(list.analyses.map((a) => a.stageCode)).toEqual(['PA', 'FA']);
    const listed = await json<{ inspectionLots: InspectionLot[] }>(
      await get(`/api/inspection-lots?deliveryId=${chain.deliveryId}`)
    );
    expect(listed.inspectionLots).toMatchObject([
      { number: 'IL000001', lotNumber: expect.any(String) },
    ]);
  });

  it('AC1 refuses a second analysis for the same lot and stage, locked or unknown stages, unknown lots and no elements', async () => {
    expect((await post('/api/analyses', analysisBody('qs_pa', '38'))).status).toBe(201);
    expect((await post('/api/analyses', analysisBody('qs_pa', '39'))).status).toBe(400);
    expect((await post('/api/analyses', analysisBody('qs_la', '39'))).status).toBe(400);
    expect((await post('/api/analyses', analysisBody('qs_nope', '39'))).status).toBe(400);
    expect(
      (await post('/api/analyses', analysisBody('qs_fa', '39', { lotId: 'lot_nope' }))).status
    ).toBe(400);
    expect(
      (await post('/api/analyses', analysisBody('qs_fa', '39', { elements: [] }))).status
    ).toBe(400);
    expect(
      (
        await post(
          '/api/analyses',
          analysisBody('qs_fa', '39', {
            elements: [
              { element: 'Ni', percentage: '1', basis: 'NDW' },
              { element: 'Ni', percentage: '2', basis: 'NDW' },
            ],
          })
        )
      ).status
    ).toBe(400);
    expect(
      (await post('/api/analyses', analysisBody('qs_fa', '39', { inspectionLotId: 'insp_nope' })))
        .status
    ).toBe(400);
    expect(
      (
        await post('/api/inspection-lots', {
          deliveryId: 'dlv_nope',
          inspector: 'X',
          inspectionDate: '2019-03-08',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await post('/api/inspection-lots', {
          deliveryId: chain.deliveryId,
          inspectionDate: '2019-03-08',
        })
      ).status
    ).toBe(400);
    expect((await get('/api/analyses/ana_nope')).status).toBe(404);
  });

  it('AC2 the active quality is FA if present, else PA, else TA', async () => {
    // No analysis stored: the material's typical analysis stands in for TA.
    expect(await activeQuality()).toMatchObject({
      stage: { code: 'TA' },
      source: 'typical',
      lines: [
        { element: 'H2O', percentage: '46' },
        { element: 'Ni', percentage: '40' },
        { element: 'Co', percentage: '4' },
      ],
    });
    await post('/api/analyses', analysisBody('qs_ta', '41'));
    expect(await activeQuality()).toMatchObject({ stage: { code: 'TA' }, source: 'analysis' });
    expect((await activeQuality()).lines.find((l) => l.element === 'Ni')?.percentage).toBe('41');
    await post('/api/analyses', analysisBody('qs_pa', '38'));
    expect(await activeQuality()).toMatchObject({ stage: { code: 'PA' } });
    await post('/api/analyses', analysisBody('qs_fa', '37'));
    const fa = await activeQuality();
    expect(fa.stage?.code).toBe('FA');
    expect(fa.lines.find((l) => l.element === 'Ni')?.percentage).toBe('37');
  });

  it('AC2 skips a stage that is not active and answers 404 for an unknown lot', async () => {
    await post('/api/analyses', analysisBody('qs_pa', '38'));
    await post('/api/analyses', analysisBody('qs_fa', '37'));
    await s.t.db.execute("UPDATE quality_stages SET status = 'inactive' WHERE id = 'qs_fa'");
    expect((await activeQuality()).stage?.code).toBe('PA');
    expect((await get('/api/lots/lot_nope/active-quality')).status).toBe(404);
    expect(activeStageCode(['TA', 'FA'])).toBe('FA');
    expect(activeStageCode(['TA', 'PA'])).toBe('PA');
    expect(activeStageCode(['LA'])).toBeNull();
  });

  it('AC3 a certificate links an inspection lot and a lot (and optionally the analysis)', async () => {
    const inspection = await inspectionLot();
    const analysis = await json<{ id: string }>(
      await post('/api/analyses', analysisBody('qs_fa', '37'))
    );
    const res = await post('/api/certificates', {
      inspectionLotId: inspection,
      lotId: chain.lotId,
      analysisId: analysis.id,
      kind: 'COA',
      issuer: 'SGS',
      issuedDate: '2019-03-12',
    });
    expect(res.status).toBe(201);
    const { id } = await json<{ id: string }>(res);
    expect(await json<Certificate>(await get(`/api/certificates/${id}`))).toMatchObject({
      number: 'CE000001',
      kind: 'COA',
      inspectionLotId: inspection,
      lotId: chain.lotId,
      analysisId: analysis.id,
      issuer: 'SGS',
    });
    for (const query of [
      `lotId=${chain.lotId}`,
      `inspectionLotId=${inspection}`,
      `contractId=${chain.contractId}`,
    ]) {
      const list = await json<{ certificates: Certificate[] }>(
        await get(`/api/certificates?${query}`)
      );
      expect(list.certificates).toHaveLength(1);
    }
  });

  it('AC3 refuses a certificate for a lot of another delivery, another lot than the inspection lot, or unknown parents', async () => {
    const inspection = await inspectionLot();
    const other = await post('/api/deliveries', {
      callOffId: chain.callOffId,
      deliveryDate: '2019-03-20',
    });
    const otherDelivery = (await json<{ id: string }>(other)).id;
    const otherLot = (
      await json<{ id: string }>(
        await post('/api/lots', {
          deliveryId: otherDelivery,
          nww: '100',
          h2oPct: '5',
          deliveryDate: '2019-03-20',
        })
      )
    ).id;
    const sibling = (
      await json<{ id: string }>(
        await post('/api/lots', {
          deliveryId: chain.deliveryId,
          nww: '100',
          h2oPct: '5',
          deliveryDate: '2019-03-20',
        })
      )
    ).id;
    const body = {
      inspectionLotId: inspection,
      lotId: chain.lotId,
      kind: 'COI',
      issuer: 'SGS',
      issuedDate: '2019-03-12',
    };
    expect((await post('/api/certificates', { ...body, lotId: otherLot })).status).toBe(400);
    expect((await post('/api/certificates', { ...body, lotId: sibling })).status).toBe(400);
    expect(
      (await post('/api/certificates', { ...body, inspectionLotId: 'insp_nope' })).status
    ).toBe(400);
    expect((await post('/api/certificates', { ...body, lotId: 'lot_nope' })).status).toBe(400);
    expect((await post('/api/certificates', { ...body, analysisId: 'ana_nope' })).status).toBe(400);
    expect((await post('/api/certificates', { ...body, kind: 'XYZ' })).status).toBe(400);
    expect((await get('/api/certificates/cert_nope')).status).toBe(404);
    expect(
      (await json<{ certificates: unknown[] }>(await get('/api/certificates'))).certificates
    ).toEqual([]);
  });
});
