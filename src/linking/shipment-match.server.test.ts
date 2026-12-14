/**
 * Story 6b1e8e06 AC3: the shipment references an invoice prints (B/L number, shipment number, vessel)
 * propose the contract's delivery that has the same reference, and name the field that matched. None or
 * several leave the choice to the person.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDelivery, updateDeliveryReferences } from '../deliveries/deliveries.server';
import { referencesFromDraft } from './draft-references';
import { proposeLinks } from './linking.server';
import { POSTING, linkingFixture, type LinkingFixture } from './test-support';
import { fixtureResponse } from '../laimon/specimens';

describe('proposing the delivery an invoice covers by its shipment references', () => {
  let f: LinkingFixture;
  let second: string;
  let secondNumber: string;

  beforeEach(async () => {
    f = await linkingFixture();
    await updateDeliveryReferences(f.tenant, f.deliveryId, {
      blNumber: 'PRB-0398',
      vessel: 'MV Ocean Pearl',
    });
    second = await createDelivery(
      f.tenant,
      {
        callOffId: f.callOffId,
        deliveryDate: '2019-01-20',
        blNumber: 'PRB-0412',
        shipmentNumber: 'SH-77',
        vessel: 'MV Ocean Pearl',
      },
      POSTING
    );
    secondNumber =
      (
        await f.db.first<{ number: string }>('SELECT number FROM deliveries WHERE id = $1', [
          second,
        ])
      )?.number ?? '';
  });
  afterEach(async () => {
    await f.db.close();
  });

  const invoice = (shipment: Record<string, string | null>, kind = 'provisional_invoice') =>
    proposeLinks(f.tenant, {
      kind: kind as 'provisional_invoice',
      contractReference: 'P118317',
      shipment,
    });

  it('AC3 the B/L number printed on the invoice proposes the one delivery that has it, case and spaces around ignored, and names the field', async () => {
    const links = await invoice({ blNumber: ' prb-0412 ' });
    expect(links.status).toBe('proposed');
    expect(links.delivery?.id).toBe(second);
    expect(links.shipment?.candidates).toEqual([
      {
        deliveryId: second,
        deliveryNumber: secondNumber,
        fields: [{ field: 'blNumber', label: 'B/L number', value: 'prb-0412' }],
      },
    ]);
    expect(links.reasons).toContain(
      `The B/L number prb-0412 printed on the document is on delivery ${secondNumber}.`
    );
  });

  it('AC3 the shipment number alone also proposes its delivery; a vessel shared with another reference still points to one delivery', async () => {
    const byShipment = await invoice({ shipmentNumber: 'sh-77' });
    expect(byShipment.status).toBe('proposed');
    expect(byShipment.delivery?.id).toBe(second);
    expect(byShipment.reasons.join(' ')).toMatch(/shipment number sh-77/);
    const both = await invoice({ blNumber: 'PRB-0412', shipmentNumber: 'SH-77' });
    expect(both.status).toBe('proposed');
    expect(both.shipment?.candidates[0]?.fields.map((x) => x.field)).toEqual([
      'blNumber',
      'shipmentNumber',
    ]);
  });

  it('AC3 a reference several deliveries share leaves the choice to the person, listing each with what matched', async () => {
    const links = await invoice({ vessel: 'MV OCEAN PEARL' });
    expect(links.status).toBe('ask');
    if (links.status !== 'ask') return;
    expect(links.asking).toBe('delivery');
    expect(links.delivery).toBeNull();
    expect(links.shipment?.candidates.map((c) => c.deliveryId).sort()).toEqual(
      [f.deliveryId, second].sort()
    );
    expect(links.openDeliveries.map((d) => d.id).sort()).toEqual([f.deliveryId, second].sort());
    expect(links.reasons.join(' ')).toMatch(/fits several deliveries/);
  });

  it('AC3 a reference no delivery has leaves the choice to the person (no fallback to a guess); dashes and spaces are not normalised', async () => {
    const unknown = await invoice({ blNumber: 'PRB 0412' });
    expect(unknown.status).toBe('ask');
    expect(unknown.shipment?.candidates).toEqual([]);
    expect(unknown.reasons.join(' ')).toMatch(
      /No open delivery of contract PC000001 has the B\/L number PRB 0412/
    );
  });

  it('AC3 an invoice that prints no shipment reference is linked as before', async () => {
    const links = await invoice({ blNumber: null, vessel: null });
    expect(links.status).toBe('ask');
    expect(links.shipment).toBeUndefined();
    expect(links.reasons.join(' ')).toMatch(
      /2 open deliveries and the document does not say which/
    );
  });

  it('AC3 the final invoice proposes the delivery the same way, read from the draft fields', async () => {
    const fields = fixtureResponse('final_invoice');
    fields.contractNumber = { value: 'P118317', confidence: 0.9, evidence: null };
    fields.provisionalInvoiceNumber = { value: null, confidence: 0, evidence: null };
    fields.blNumber = { value: 'PRB-0412', confidence: 0.9, evidence: 'B/L No. PRB-0412' };
    const refs = referencesFromDraft('final_invoice', fields);
    expect(refs?.shipment).toMatchObject({ blNumber: 'PRB-0412', vessel: null });
    const links = await proposeLinks(f.tenant, refs!);
    expect(links.delivery?.id).toBe(second);
    expect(links.shipment?.candidates[0]?.fields[0]?.label).toBe('B/L number');
  });
});
