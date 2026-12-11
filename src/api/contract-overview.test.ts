import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSampleChain,
  json,
  setupApp,
  type SampleChain,
  type Setup,
} from '../contracts/test-support';
import { overviewFigures, overviewTabs, type ContractOverview } from '../contracts/overview';
import { call } from '../test/context';

describe('contract overview', () => {
  let s: Setup;
  let chain: SampleChain;
  const post = async (path: string, body: unknown) =>
    (
      await json<{ id: string }>(
        await call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body })
      )
    ).id;
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSampleChain(s);
    const analysisId = await post('/api/analyses', {
      lotId: chain.lotId,
      stageId: 'qs_fa',
      analysisDate: '2019-03-10',
      elements: [
        { element: 'Ni', percentage: '40', basis: 'NDW' },
        { element: 'H2O', percentage: '46', basis: 'NWW' },
      ],
    });
    const inspectionLotId = await post('/api/inspection-lots', {
      deliveryId: chain.deliveryId,
      lotId: chain.lotId,
      inspector: 'SGS',
      inspectionDate: '2019-03-08',
    });
    await post('/api/certificates', {
      inspectionLotId,
      lotId: chain.lotId,
      analysisId,
      kind: 'COA',
      issuer: 'SGS',
      issuedDate: '2019-03-12',
    });
    for (const kind of ['provisional', 'final']) {
      await post('/api/invoices', {
        contractId: chain.contractId,
        deliveryId: chain.deliveryId,
        kind,
        invoiceDate: '2019-03-15',
        lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' }],
      });
    }
    const form = new FormData();
    form.set('objectType', 'delivery');
    form.set('objectId', chain.deliveryId);
    form.set('file', new File(['%PDF-1.4 x'], 'bl.pdf', { type: 'application/pdf' }));
    await call(s.t.app, s.t.env, 'POST', '/api/documents', { cookie: s.cookie, body: form });
  });

  it('AC1 the tabs are overview, deliveries and lots, quality, invoices, pricing lines, hedging lines, waterfall, documents', () => {
    expect(overviewTabs.map((t) => t.label)).toEqual([
      'Overview',
      'Deliveries and lots',
      'Quality',
      'Invoices',
      'Pricing lines',
      'Hedging lines',
      'Waterfall',
      'Documents',
    ]);
  });

  it('AC1 one read brings the contract with every related object', async () => {
    const overview = await json<ContractOverview>(
      await get(`/api/contracts/${chain.contractId}/overview`)
    );
    expect(overview.contract.number).toBe('PC000001');
    expect(overview.callOffs).toHaveLength(1);
    expect(overview.deliveries).toHaveLength(1);
    expect(overview.lots).toHaveLength(1);
    expect(overview.totals).toMatchObject({ lots: 1, nwwKg: '50000', ndwKg: '27000' });
    expect(overview.deliveryTotals[0]?.totals.lots).toBe(1);
    expect(overview.inspectionLots).toHaveLength(1);
    expect(overview.analyses).toHaveLength(1);
    expect(overview.certificates).toHaveLength(1);
    expect(overview.activeQuality[0]?.quality.stage?.code).toBe('FA');
    expect(overview.invoices.map((i) => i.kind)).toEqual(['provisional', 'final']);
    expect(overview.pricingLines).toHaveLength(4); // provisional and final per metal
    expect(overview.documents).toMatchObject([{ objectType: 'delivery', filename: 'bl.pdf' }]);
    expect((await get('/api/contracts/con_nope/overview')).status).toBe(404);
  });

  it('AC2 every figure on the overview has a provenance record that opens', async () => {
    const overview = await json<ContractOverview>(
      await get(`/api/contracts/${chain.contractId}/overview`)
    );
    const figures = overviewFigures(overview);
    expect(figures.length).toBeGreaterThan(30);
    const missing: string[] = [];
    for (const f of figures) {
      const query = new URLSearchParams({
        objectType: f.objectType,
        objectId: f.objectId,
        field: f.field,
      });
      const res = await get(`/api/provenance?${query.toString()}`);
      if (res.status !== 200) missing.push(`${f.objectType} ${f.field}`);
    }
    expect(missing).toEqual([]);
  });

  it('AC2 the roll-up figures carry what they added up from', async () => {
    const lot2 = await post('/api/lots', {
      deliveryId: chain.deliveryId,
      nww: '10',
      unit: 'mt',
      h2oPct: '50',
      deliveryDate: '2019-03-06',
    });
    expect(lot2).toBeTruthy();
    const why = await json<{
      latest: { value: string; inputs: { name: string; value: string }[] };
    }>(await get(`/api/provenance?objectType=contract&objectId=${chain.contractId}&field=nwwKg`));
    expect(why.latest.value).toBe('60000');
    expect(why.latest.inputs.map((i) => i.value)).toEqual(['50000', '10000']);
  });
});
