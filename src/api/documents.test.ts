import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSampleChain,
  json,
  setupApp,
  type SampleChain,
  type Setup,
} from '../contracts/test-support';
import type { DocumentInfo } from '../contracts/documents';
import { call } from '../test/context';

function pdf(name = 'contract.pdf', content = '%PDF-1.4 test'): File {
  return new File([content], name, { type: 'application/pdf' });
}

describe('documents on contracts, deliveries, analyses and invoices', () => {
  let s: Setup;
  let chain: SampleChain;
  let analysisId: string;
  let invoiceId: string;

  const upload = (objectType: string, objectId: string, file: File | string = pdf()) => {
    const form = new FormData();
    form.set('objectType', objectType);
    form.set('objectId', objectId);
    form.set('file', file);
    return call(s.t.app, s.t.env, 'POST', '/api/documents', { cookie: s.cookie, body: form });
  };
  const list = async (objectType: string, objectId: string) =>
    json<{ documents: DocumentInfo[] }>(
      await call(
        s.t.app,
        s.t.env,
        'GET',
        `/api/documents?objectType=${objectType}&objectId=${objectId}`,
        { cookie: s.cookie }
      )
    );

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSampleChain(s);
    const post = async (path: string, body: unknown) =>
      (
        await json<{ id: string }>(
          await call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body })
        )
      ).id;
    analysisId = await post('/api/analyses', {
      lotId: chain.lotId,
      stageId: 'qs_fa',
      analysisDate: '2019-03-10',
      elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
    });
    invoiceId = await post('/api/invoices', {
      contractId: chain.contractId,
      deliveryId: chain.deliveryId,
      kind: 'provisional',
      invoiceDate: '2019-03-15',
      lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '12000' }],
    });
  });

  it('AC1 a PDF can be attached to a contract, delivery, analysis and invoice', async () => {
    const targets: [string, string][] = [
      ['contract', chain.contractId],
      ['delivery', chain.deliveryId],
      ['analysis', analysisId],
      ['invoice', invoiceId],
    ];
    for (const [type, id] of targets) {
      const res = await upload(type, id, pdf(`${type}.pdf`));
      expect(res.status).toBe(201);
      const { documents } = await list(type, id);
      expect(documents).toMatchObject([
        { objectType: type, objectId: id, filename: `${type}.pdf`, contentType: 'application/pdf' },
      ]);
      // and it opens through the attachment download
      const file = await call(s.t.app, s.t.env, 'GET', `/attachments/${documents[0]?.id}`, {
        cookie: s.cookie,
      });
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(await file.text()).toBe('%PDF-1.4 test');
    }
    expect((await list('contract', chain.deliveryId)).documents).toEqual([]);
  });

  it('AC1 refuses a file that is not a PDF, an empty or oversized one, an unknown object or type', async () => {
    expect((await upload('contract', chain.contractId, pdf('x.pdf', 'not a pdf'))).status).toBe(
      400
    );
    expect((await upload('contract', chain.contractId, pdf('x.pdf', ''))).status).toBe(400);
    expect(
      (
        await upload(
          'contract',
          chain.contractId,
          pdf('big.pdf', '%PDF-' + 'x'.repeat(10 * 1024 * 1024))
        )
      ).status
    ).toBe(400);
    expect((await upload('contract', 'con_nope')).status).toBe(400);
    expect((await upload('lot', chain.lotId)).status).toBe(400);
    expect((await upload('contract', chain.contractId, 'text, not a file')).status).toBe(400);
    expect(
      (await call(s.t.app, s.t.env, 'POST', '/api/documents', { cookie: s.cookie, body: {} }))
        .status
    ).toBe(400);
    expect(
      (
        await call(s.t.app, s.t.env, 'GET', '/api/documents?objectType=lot&objectId=x', {
          cookie: s.cookie,
        })
      ).status
    ).toBe(400);
    expect((await list('contract', chain.contractId)).documents).toEqual([]);
  });
});
