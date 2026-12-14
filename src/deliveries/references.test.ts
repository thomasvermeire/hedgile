/** Story 6b1e8e06: shipment references of a delivery, their input rules and how an invoice matches them. */
import { describe, expect, it } from 'vitest';
import { deliveryInput } from './deliveries';
import {
  NO_SHIPMENT_REFERENCES,
  matchShipment,
  printedReferences,
  referencesBody,
  referencesOf,
  sameReference,
  shipmentMatchText,
  shipmentReferencesInput,
  type ShipmentReferences,
} from './references';

const refs = (r: Partial<ShipmentReferences>): ShipmentReferences => ({
  ...NO_SHIPMENT_REFERENCES,
  ...r,
});

describe('shipment references of a delivery', () => {
  it('AC1 every reference is optional: left out or empty is unknown (null), never an empty string', () => {
    const none = deliveryInput.parse({ callOffId: 'co_1', deliveryDate: '2018-12-15' });
    expect(referencesOf(none)).toEqual(NO_SHIPMENT_REFERENCES);
    const blank = shipmentReferencesInput.parse({
      blNumber: '  ',
      blDate: '',
      vessel: null,
      shipmentNumber: '',
      placeOfLoading: '',
    });
    expect(referencesOf(blank)).toEqual(NO_SHIPMENT_REFERENCES);
    const all = deliveryInput.parse({
      callOffId: 'co_1',
      deliveryDate: '2018-12-15',
      blNumber: ' PRB-0412 ',
      blDate: '2018-12-12',
      vessel: 'MV Ocean Pearl',
      shipmentNumber: 'SH-77',
      placeOfLoading: 'Port of Prony Bay, New Caledonia',
    });
    expect(referencesOf(all)).toEqual({
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: 'MV Ocean Pearl',
      shipmentNumber: 'SH-77',
      placeOfLoading: 'Port of Prony Bay, New Caledonia',
    });
  });

  it('AC1 the B/L date must be a date (YYYY-MM-DD) and a reference at most 100 characters', () => {
    expect(shipmentReferencesInput.safeParse({ blDate: '12/12/2018' }).success).toBe(false);
    expect(shipmentReferencesInput.safeParse({ vessel: 'x'.repeat(101) }).success).toBe(false);
  });

  it('AC1 the delivery form posts the five references', () => {
    const form = new FormData();
    form.set('blNumber', ' PRB-0412 ');
    form.set('vessel', 'MV Ocean Pearl');
    expect(referencesBody(form)).toEqual({
      blNumber: 'PRB-0412',
      blDate: '',
      vessel: 'MV Ocean Pearl',
      shipmentNumber: '',
      placeOfLoading: '',
    });
  });
});

describe('matching an invoice to a delivery by its shipment references', () => {
  const deliveries = [
    { id: 'd1', number: 'PC000001/01/1', references: refs({ blNumber: 'PRB-0412' }) },
    {
      id: 'd2',
      number: 'PC000001/01/2',
      references: refs({ vessel: 'MV Ocean Pearl', shipmentNumber: 'SH-77' }),
    },
    { id: 'd3', number: 'PC000001/01/3', references: NO_SHIPMENT_REFERENCES },
  ];

  it('AC3 references match exactly after trimming and ignoring case; spaces and dashes inside are not normalised', () => {
    expect(sameReference(' prb-0412 ', 'PRB-0412')).toBe(true);
    expect(sameReference('PRB 0412', 'PRB-0412')).toBe(false);
    expect(sameReference('PRB0412', 'PRB-0412')).toBe(false);
    expect(sameReference('', '')).toBe(false);
    expect(sameReference(null, null)).toBe(false);
  });

  it('AC3 one delivery shares a printed reference: it is the only candidate and the field that matched is named', () => {
    const match = matchShipment(printedReferences({ blNumber: 'prb-0412 ' }), deliveries);
    expect(match.candidates).toEqual([
      {
        deliveryId: 'd1',
        deliveryNumber: 'PC000001/01/1',
        fields: [{ field: 'blNumber', label: 'B/L number', value: 'prb-0412' }],
      },
    ]);
    expect(shipmentMatchText(match, 'd1')).toBe(
      'Proposed: delivery PC000001/01/1, because its B/L number prb-0412 matches the invoice.'
    );
  });

  it('AC3 the B/L date and the place of loading are never matched on', () => {
    expect(
      printedReferences({ blDate: '2018-12-12', placeOfLoading: 'Port of Prony Bay' })
    ).toEqual([]);
  });

  it('AC3 references that fit several deliveries, or none, leave the choice to the person', () => {
    const several = matchShipment(
      printedReferences({ blNumber: 'PRB-0412', vessel: 'mv ocean pearl' }),
      deliveries
    );
    expect(several.candidates.map((c) => [c.deliveryId, c.fields.map((f) => f.field)])).toEqual([
      ['d1', ['blNumber']],
      ['d2', ['vessel']],
    ]);
    expect(shipmentMatchText(several, null)).toBe(
      "The invoice's B/L number PRB-0412 and vessel or conveyance mv ocean pearl match several deliveries (PC000001/01/1: B/L number; PC000001/01/2: Vessel or conveyance). Choose the one it covers."
    );
    const none = matchShipment(printedReferences({ shipmentNumber: 'SH-99' }), deliveries);
    expect(none.candidates).toEqual([]);
    expect(shipmentMatchText(none, null)).toBe(
      "No open delivery of this contract has the invoice's shipment number SH-99. Choose the delivery it covers, or create one."
    );
  });
});
