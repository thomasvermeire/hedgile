import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLot } from '../deliveries/deliveries.server';
import {
  addSecondDelivery,
  linkingFixture,
  POSTING,
  type LinkingFixture,
} from '../linking/test-support';
import {
  listAnalyses,
  listCertificates,
  listInspectionLots,
  getActiveQuality,
} from './analysis.server';
import { parseCoaLots } from './coa-lots';
import {
  linkCertificate,
  registerCertificate,
  type CertificateReferences,
} from './certificate-intake.server';

const coiRefs: CertificateReferences = {
  kind: 'COI',
  client: 'Hedgile Limited',
  clientReference: 'P118317',
  inspectionNumber: 'MM/52651',
};
const coaRefs: CertificateReferences = { ...coiRefs, kind: 'COA' };

const COA_TEXT = ['Lot 01: Ni 38.26%; Co 2.39%; Fe 0.40%', 'Lot 02: Ni 38.30%; Co 2.41%'].join(
  '\n'
);

describe('certificates linked to the delivery', () => {
  let f: LinkingFixture;
  beforeEach(async () => {
    f = await linkingFixture();
    // A second lot, so the delivery has Lot 01 and Lot 02
    await createLot(
      f.tenant,
      { deliveryId: f.deliveryId, nww: '20000', h2oPct: '47', deliveryDate: '2018-12-13' },
      POSTING
    );
  });
  afterEach(async () => {
    await f.db.close();
  });

  const coi = (overrides: Record<string, unknown> = {}) => ({
    deliveryId: f.deliveryId,
    kind: 'COI',
    certificateNumber: 'MM/52651',
    issuer: 'Alex Stewart',
    issuedDate: '2018-12-20',
    ...overrides,
  });
  const coa = (overrides: Record<string, unknown> = {}) => ({
    deliveryId: f.deliveryId,
    kind: 'COA',
    certificateNumber: 'GLN-COA-2019-0052',
    inspectionNumber: 'MM/52651',
    issuer: 'Glencore',
    issuedDate: '2019-01-10',
    stageId: 'qs_fa',
    lots: parseCoaLots(COA_TEXT).lots,
    ...overrides,
  });

  it('AC1 CoI MM/52651 and CoA GLN-COA-2019-0052 link via client Hedgile Limited, client reference P118317 and inspection MM/52651', async () => {
    const first = await linkCertificate(f.tenant, coiRefs);
    expect(first.link.status).toBe('proposed');
    expect(first.link.delivery?.id).toBe(f.deliveryId);
    expect(first.inspection).toBeNull();

    const registered = await registerCertificate(f.tenant, coi(), POSTING);
    expect(registered).toMatchObject({ inspectionCreated: true, analysisIds: [] });
    expect(registered.certificateIds).toHaveLength(2);
    const inspections = await listInspectionLots(f.tenant, { deliveryId: f.deliveryId });
    expect(inspections).toHaveLength(1);
    expect(inspections[0]).toMatchObject({
      id: registered.inspectionLotId,
      externalNumber: 'MM/52651',
      lotId: null,
      inspector: 'Alex Stewart',
    });

    // The CoA names the same inspection: it is linked to the inspection the CoI created
    const second = await linkCertificate(f.tenant, coaRefs);
    expect(second.link.status).toBe('proposed');
    expect(second.link.delivery?.id).toBe(f.deliveryId);
    expect(second.inspection?.id).toBe(registered.inspectionLotId);

    const analysed = await registerCertificate(f.tenant, coa(), POSTING);
    expect(analysed).toMatchObject({
      inspectionLotId: registered.inspectionLotId,
      inspectionCreated: false,
    });
    expect(analysed.analysisIds).toHaveLength(2);
    expect(await listInspectionLots(f.tenant, { deliveryId: f.deliveryId })).toHaveLength(1);

    const certificates = await listCertificates(f.tenant, { contractId: f.contractId });
    expect(certificates.filter((c) => c.kind === 'COI')).toHaveLength(2);
    const coas = certificates.filter((c) => c.kind === 'COA');
    expect(coas.map((c) => c.externalNumber)).toEqual(['GLN-COA-2019-0052', 'GLN-COA-2019-0052']);
    expect(coas.every((c) => c.inspectionLotId === registered.inspectionLotId)).toBe(true);
    expect(coas.every((c) => c.analysisId !== null)).toBe(true);

    const analyses = await listAnalyses(f.tenant, { contractId: f.contractId });
    expect(analyses.map((a) => a.stageCode)).toEqual(['FA', 'FA']);
    expect(analyses[0]?.elements).toEqual([
      { element: 'Ni', percentage: '38.26', basis: 'NDW' },
      { element: 'Co', percentage: '2.39', basis: 'NDW' },
      { element: 'Fe', percentage: '0.4', basis: 'NDW' },
    ]);
    expect((await getActiveQuality(f.tenant, f.lotId))?.stage?.code).toBe('FA');
  });

  it('AC1 refuses a certificate number twice, a lot the delivery does not have and a CoA without stage or lots', async () => {
    await registerCertificate(f.tenant, coi(), POSTING);
    await expect(registerCertificate(f.tenant, coi(), POSTING)).rejects.toThrow(
      /already registered as CE/
    );
    await expect(
      registerCertificate(
        f.tenant,
        coa({ lots: [{ lotNo: 5, elements: [{ element: 'Ni', percentage: '38' }] }] }),
        POSTING
      )
    ).rejects.toThrow(/Lot 05 is not a lot of delivery/);
    await expect(
      registerCertificate(f.tenant, coa({ stageId: undefined }), POSTING)
    ).rejects.toThrow();
    await expect(registerCertificate(f.tenant, coa({ lots: [] }), POSTING)).rejects.toThrow();
    // Nothing of the failed CoAs was written
    expect(await listAnalyses(f.tenant, { contractId: f.contractId })).toEqual([]);
    // The same stage twice for a lot is refused before anything is written
    await registerCertificate(f.tenant, coa(), POSTING);
    await expect(
      registerCertificate(f.tenant, coa({ certificateNumber: 'GLN-COA-2019-0099' }), POSTING)
    ).rejects.toThrow(/already has an analysis/);
    expect(await listAnalyses(f.tenant, { contractId: f.contractId })).toHaveLength(2);
  });

  it('AC1 refuses a delivery of another organisation and a delivery without lots', async () => {
    await expect(
      registerCertificate(f.rival, coi({ certificateNumber: 'X1' }), POSTING)
    ).rejects.toThrow(/Choose one of your deliveries/);
    const empty = await addSecondDelivery(f, null);
    await f.db.execute('DELETE FROM lots WHERE delivery_id = $1', [empty]);
    await expect(
      registerCertificate(f.tenant, coi({ deliveryId: empty, certificateNumber: 'X2' }), POSTING)
    ).rejects.toThrow(/no lots to certify/);
  });

  it('AC2 asks the user and lists the open deliveries when the references do not match an open delivery', async () => {
    const second = await addSecondDelivery(f, null);
    // Client reference unknown
    const unknown = await linkCertificate(f.tenant, { ...coaRefs, clientReference: 'P000000' });
    expect(unknown.link.status).toBe('ask');
    if (unknown.link.status === 'ask') {
      expect(unknown.link.openDeliveries.map((d) => d.id).sort()).toEqual(
        [f.deliveryId, second].sort()
      );
    }
    // Contract known but its two open deliveries cannot be told apart by the inspection number
    const ambiguous = await linkCertificate(f.tenant, coaRefs);
    expect(ambiguous.link.status).toBe('ask');
    expect(ambiguous.inspection).toBeNull();
    if (ambiguous.link.status === 'ask') {
      expect(ambiguous.link.asking).toBe('delivery');
      expect(ambiguous.link.question).toContain('Which delivery');
      expect(ambiguous.link.openDeliveries.map((d) => d.id).sort()).toEqual(
        [f.deliveryId, second].sort()
      );
    }
    // The user's answer settles it
    const answered = await linkCertificate(f.tenant, { ...coaRefs, deliveryId: second });
    expect(answered.link.status).toBe('proposed');
    expect(answered.link.delivery?.id).toBe(second);
  });

  it('AC2 a delivery already invoiced finally is no longer offered', async () => {
    await f.db.execute(
      `INSERT INTO invoices (id, organisation_id, contract_id, delivery_id, number, kind, invoice_date, currency,
         nww_kg, ndw_kg, metals_total, charges_total, total, invoiced_pct, amount_due, posting_date)
       VALUES ('inv_f', 'org_hedgile', $1, $2, 'PI000009', 'final', '2019-02-01', 'USD', 1, 1, 0, 0, 0, 100, 0, '2019-02-01')`,
      [f.contractId, f.deliveryId]
    );
    const result = await linkCertificate(f.tenant, coaRefs);
    expect(result.link.status).toBe('ask');
    if (result.link.status === 'ask') expect(result.link.openDeliveries).toEqual([]);
  });

  it('reads the assays per lot of a certificate of analysis and reports lines it cannot read', () => {
    const { lots, unreadable } = parseCoaLots(`${COA_TEXT}\nLot 03: n/a\nsomething else`);
    expect(lots.map((l) => l.lotNo)).toEqual([1, 2]);
    expect(unreadable).toEqual(['Lot 03: n/a', 'something else']);
    expect(parseCoaLots('Lot 7: Ni 38,5').lots[0]).toEqual({
      lotNo: 7,
      elements: [{ element: 'Ni', percentage: '38.5' }],
    });
  });
});
