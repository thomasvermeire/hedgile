import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createPartner, partnerInput } from '../partners/partners.server';
import { referencesFromDraft } from './draft-references';
import { listOpenContracts, listOpenDeliveries, proposeLinks } from './linking.server';
import type { LinkProposal, LinkQuestion, LinkResult } from './linking';
import { addSecondDelivery, linkingFixture, POSTING, type LinkingFixture } from './test-support';

function proposed(result: LinkResult): LinkProposal {
  if (result.status !== 'proposed') throw new Error(`asked instead: ${result.question}`);
  return result;
}
function asked(result: LinkResult): LinkQuestion {
  if (result.status !== 'ask') throw new Error('proposed instead');
  return result;
}

describe('assisted linking', () => {
  let f: LinkingFixture;
  beforeEach(async () => {
    f = await linkingFixture();
  });
  afterEach(async () => {
    await f.db.close();
  });

  it('AC1 proposes GLN-PI-2018-0412 against P118317 (Glencore 54917731) and its delivery, with the reasons', async () => {
    const result = proposed(
      await proposeLinks(f.tenant, {
        kind: 'proforma_invoice',
        partnerName: 'Glencore International AG',
        contractReference: 'P118317',
        counterpartyReference: '54917731',
      })
    );
    expect(result.contract).toMatchObject({
      id: f.contractId,
      number: 'PC000001',
      externalNumber: 'P118317',
    });
    expect(result.delivery).toMatchObject({ id: f.deliveryId, number: f.deliveryNumber });
    const why = result.reasons.join(' ');
    expect(why).toContain('P118317');
    expect(why).toContain('PC000001');
    expect(why).toContain('54917731');
    expect(why).toContain('Glencore International AG');
    expect(why).toContain(`Delivery ${f.deliveryNumber} is the only open delivery`);
  });

  it('AC1 matches the reference without regard to case or spaces, and our own number too', async () => {
    const byOurs = proposed(
      await proposeLinks(f.tenant, { kind: 'proforma_invoice', contractReference: ' pc000001 ' })
    );
    expect(byOurs.contract.id).toBe(f.contractId);
    const lower = proposed(
      await proposeLinks(f.tenant, { kind: 'proforma_invoice', contractReference: 'p118317' })
    );
    expect(lower.contract.id).toBe(f.contractId);
  });

  it('AC3 provisional invoice: P118317 is our contract number (ourReference) of PC000001 and the reason says so', async () => {
    // The seller's number is 54917731 (external_number); P118317 is the buyer's own reference.
    await f.db.execute(
      "UPDATE contracts SET our_reference = 'P118317', external_number = '54917731' WHERE id = $1",
      [f.contractId]
    );
    const byOurs = proposed(
      await proposeLinks(f.tenant, {
        kind: 'provisional_invoice',
        partnerName: 'Glencore International AG',
        contractReference: 'P118317',
      })
    );
    expect(byOurs.contract).toMatchObject({ id: f.contractId, number: 'PC000001' });
    expect(byOurs.reasons.join(' ')).toContain('is our contract number of contract PC000001');
    expect(byOurs.delivery?.id).toBe(f.deliveryId);
    // The same document printing the seller's number links the same contract, saying which one matched
    const byTheirs = proposed(
      await proposeLinks(f.tenant, { kind: 'provisional_invoice', contractReference: '54917731' })
    );
    expect(byTheirs.contract.id).toBe(f.contractId);
    expect(byTheirs.reasons.join(' ')).toContain(
      "is the counterparty's number of contract PC000001"
    );
  });

  it('AC3 the draft link check of a purchase contract draft finds the existing contract by ourReference', async () => {
    await f.db.execute(
      "UPDATE contracts SET our_reference = 'P118317', external_number = '54917731' WHERE id = $1",
      [f.contractId]
    );
    const field = (value: string) => ({ value, confidence: 0.9, evidence: value });
    const refs = referencesFromDraft('purchase_contract', {
      vendor: field('Glencore International AG'),
      ourReference: field('P118317'),
      contractNumber: field('54917731'),
      theirReference: field('54917731'),
    });
    expect(refs?.contractReference).toBe('P118317');
    const result = proposed(await proposeLinks(f.tenant, refs!));
    expect(result.contract).toMatchObject({ id: f.contractId, number: 'PC000001' });
    expect(result.reasons.join(' ')).not.toContain('No contract has the reference');
  });

  it('AC3 provisional invoice: a number that is neither reference asks which contract', async () => {
    const question = asked(
      await proposeLinks(f.tenant, {
        kind: 'provisional_invoice',
        partnerName: 'Glencore International AG',
        contractReference: 'P999999',
      })
    );
    expect(question.asking).toBe('contract');
    expect(question.reasons.join(' ')).toContain('No contract has the reference P999999');
  });

  it('AC1 asks instead of proposing when their reference disagrees with the contract', async () => {
    const question = asked(
      await proposeLinks(f.tenant, {
        kind: 'proforma_invoice',
        contractReference: 'P118317',
        counterpartyReference: '99999999',
      })
    );
    expect(question.asking).toBe('contract');
    expect(question.reasons.join(' ')).toContain('counterparty reference');
    expect(question.openContracts.map((c) => c.id)).toEqual([f.contractId]);
  });

  it('AC1 asks which delivery when the contract has several open deliveries', async () => {
    const second = await addSecondDelivery(f, null);
    const question = asked(
      await proposeLinks(f.tenant, {
        kind: 'proforma_invoice',
        contractReference: 'P118317',
      })
    );
    expect(question.asking).toBe('delivery');
    expect(question.contract?.id).toBe(f.contractId);
    expect(question.openDeliveries.map((d) => d.id).sort()).toEqual([f.deliveryId, second].sort());
    // The user's answer is taken as given
    const answered = proposed(
      await proposeLinks(f.tenant, {
        kind: 'proforma_invoice',
        contractReference: 'P118317',
        deliveryId: second,
      })
    );
    expect(answered.delivery?.id).toBe(second);
    expect(answered.reasons.join(' ')).toContain('You chose delivery');
  });

  it('AC2 links CoI MM/52651 and CoA GLN-COA-2019-0052 via client Hedgile Limited, client reference P118317 and inspection MM/52651', async () => {
    const second = await addSecondDelivery(f, null);
    // The inspection MM/52651 is already known on the first delivery
    await (
      await import('../quality/analysis.server')
    ).createInspectionLot(
      f.tenant,
      {
        deliveryId: f.deliveryId,
        inspector: 'Alex Stewart',
        inspectionDate: '2018-12-20',
        externalNumber: 'MM/52651',
      },
      POSTING
    );
    for (const kind of ['certificate_of_inspection', 'certificate_of_analysis'] as const) {
      const result = proposed(
        await proposeLinks(f.tenant, {
          kind,
          clientName: 'Hedgile Limited',
          contractReference: 'P118317',
          inspectionNumber: 'MM/52651',
        })
      );
      expect(result.contract.id).toBe(f.contractId);
      // Two deliveries are open, so only the inspection number can decide
      expect(result.delivery?.id).toBe(f.deliveryId);
      expect(result.delivery?.id).not.toBe(second);
      const why = result.reasons.join(' ');
      expect(why).toContain('Client Hedgile Limited is Hedgile');
      expect(why).toContain('P118317');
      expect(why).toContain('Inspection MM/52651');
    }
  });

  it('AC2 asks when the certificate is addressed to someone else', async () => {
    const question = asked(
      await proposeLinks(f.tenant, {
        kind: 'certificate_of_analysis',
        clientName: 'Traxys Far East Limited',
        contractReference: 'P118317',
      })
    );
    expect(question.reasons.join(' ')).toContain('not to Hedgile');
    expect(question.contract).toBeNull();
  });

  it('AC3 asks for the partner when the reference is missing and the partner unknown', async () => {
    const question = asked(await proposeLinks(f.tenant, { kind: 'proforma_invoice' }));
    expect(question.asking).toBe('partner');
    expect(question.question).toContain('Which partner');
    expect(question.partner.status).toBe('unknown');
    expect(question.reasons.join(' ')).toContain('no contract reference');
    // With the partner unknown every open contract and delivery is offered
    expect(question.openContracts.map((c) => c.id)).toEqual([f.contractId]);
    expect(question.openDeliveries.map((d) => d.id)).toEqual([f.deliveryId]);
  });

  it('AC3 lists the open contracts and deliveries of the partner when the reference is missing or unknown', async () => {
    const other = await createContract(f.tenant, sampleContract(), POSTING);
    await createContract(
      f.tenant,
      sampleContract({ direction: 'sales', partnerId: 'bp_traxys_fe' }),
      POSTING
    );
    for (const contractReference of [null, 'P000000']) {
      const question = asked(
        await proposeLinks(f.tenant, {
          kind: 'proforma_invoice',
          partnerName: 'Glencore',
          contractReference,
        })
      );
      expect(question.asking).toBe('contract');
      expect(question.partner).toMatchObject({ status: 'matched', partner: { id: 'bp_glencore' } });
      expect(question.openContracts.map((c) => c.id).sort()).toEqual([f.contractId, other].sort());
      expect(question.openDeliveries.map((d) => d.id)).toEqual([f.deliveryId]);
    }
  });

  it('AC3 refuses a reference of another partner than the one named', async () => {
    await createPartner(f.tenant, 'vendor', partnerInput.parse({ name: 'Nornickel Trading SA' }));
    const question = asked(
      await proposeLinks(f.tenant, {
        kind: 'proforma_invoice',
        partnerName: 'Nornickel Trading',
        contractReference: 'P118317',
      })
    );
    expect(question.asking).toBe('contract');
  });

  it('AC3 asks which contract when the reference fits several', async () => {
    await createContract(f.tenant, sampleContract({ externalNumber: 'P118317' }), POSTING);
    const question = asked(
      await proposeLinks(f.tenant, { kind: 'proforma_invoice', contractReference: 'P118317' })
    );
    expect(question.asking).toBe('contract');
    expect(question.openContracts).toHaveLength(2);
  });

  it('AC3 only open contracts and deliveries are offered', async () => {
    await f.db.execute("UPDATE contracts SET status = 'closed' WHERE id = $1", [f.contractId]);
    expect(await listOpenContracts(f.tenant)).toEqual([]);
    expect(await listOpenDeliveries(f.tenant)).toEqual([]);
  });
});
