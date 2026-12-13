import { describe, expect, it } from 'vitest';
import {
  confirmBody,
  formErrors,
  isoDates,
  parseQuantity,
  pickByName,
  plainNumber,
  prefillFor,
} from './confirm-form';
import { fixtureResponse } from './specimens';

describe('printed values as the form shows them', () => {
  it('AC1: plain numbers lose thousands separators and the percent sign, other text stays', () => {
    expect(plainNumber('1,234.56')).toBe('1234.56');
    expect(plainNumber('46 %')).toBe('46');
    expect(plainNumber('3,084,961.91')).toBe('3084961.91');
    expect(plainNumber('11,454.54545')).toBe('11454.54545');
    expect(plainNumber('about 40')).toBe('about 40');
    expect(plainNumber(null)).toBe('');
  });

  it('AC1: quantity and unit are split, dates are found in periods', () => {
    expect(parseQuantity('1,643,518.52 kg')).toEqual({ quantity: '1643518.52', unit: 'kg' });
    expect(parseQuantity('5,000 tonnes')).toEqual({ quantity: '5000', unit: 'mt' });
    expect(parseQuantity('lots of it')).toEqual({ quantity: 'lots of it', unit: '' });
    expect(isoDates('2018-12-03 to 2018-12-14')).toEqual(['2018-12-03', '2018-12-14']);
  });

  it('AC1: the contract form starts from the specimen P118317', () => {
    expect(prefillFor('purchase_contract', fixtureResponse('purchase_contract'))).toEqual({
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      contractType: '',
      expectedDeliveryMonth: '2018-12',
      expectedShipmentMonth: '',
      currency: 'USD',
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
      originCountry: 'NC',
      originText: 'New Caledonia',
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      toleranceOption: '',
      provisionalPct: '90',
      paymentDaysProvisional: '',
      paymentDaysFinal: '',
    });
  });

  it('AC1: names are matched without case and punctuation, and only when one fits', () => {
    const materials = [{ name: 'Intermediate Product of Nickel Metallurgy' }, { name: 'Copper' }];
    const name = (m: { name: string }) => m.name;
    expect(pickByName(materials, 'intermediate product of nickel metallurgy.', name)).toBe(
      materials[0]
    );
    expect(pickByName(materials, 'Zinc', name)).toBeNull();
    expect(pickByName([{ name: 'Nickel A' }, { name: 'Nickel B' }], 'nickel', name)).toBeNull();
  });
});

describe('the confirm API body from the form', () => {
  const form = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };

  it('AC3: a contract form becomes the contract body, leaving out what is empty', () => {
    const built = confirmBody(
      'purchase_contract',
      form({
        partnerId: 'bp_glencore',
        externalNumber: 'P118317',
        startDate: '2018-11-18',
        endDate: '2018-12-13',
        currency: 'USD',
        postingDate: '2018-11-18',
        materialId: 'mat_m0001',
        quantity: '1643518.52',
        unit: 'kg',
        'pricing.1.metalReferenceId': 'ref_lme_ni_cash',
        'pricing.1.payablePct': '75',
        'pricing.1.qpRule': 'first_n_business_days',
        'pricing.1.qpN': '10',
        'pricing.1.qpOffset': '1',
      })
    );
    expect(built).toEqual({
      ok: true,
      body: {
        partnerId: 'bp_glencore',
        externalNumber: 'P118317',
        startDate: '2018-11-18',
        endDate: '2018-12-13',
        currency: 'USD',
        postingDate: '2018-11-18',
        charges: [],
        analysis: [],
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1643518.52',
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: 'ref_lme_ni_cash',
                payablePct: '75',
                qpRule: 'first_n_business_days',
                qpN: 10,
                qpOffset: 1,
              },
            ],
          },
        ],
      },
    });
  });

  it('AC3: an invoice form becomes the invoice body; only a final invoice settles another', () => {
    const entries = {
      contractId: 'con_1',
      deliveryId: 'del_1',
      settlesInvoiceId: 'inv_1',
      invoicedPct: '90',
      invoiceDate: '2018-12-20',
      'line.0.element': 'Ni',
      'line.0.assayPct': '100',
      'line.0.payablePct': '100',
      'line.0.metalPrice': '1',
    };
    const lines = [{ element: 'Ni', assayPct: '100', payablePct: '100', metalPrice: '1' }];
    expect(confirmBody('proforma_invoice', form(entries))).toMatchObject({
      ok: true,
      body: { contractId: 'con_1', deliveryId: 'del_1', invoicedPct: '90', lines },
    });
    const proforma = confirmBody('proforma_invoice', form(entries));
    expect(proforma.ok && 'settlesInvoiceId' in proforma.body).toBe(false);
    const final = confirmBody('final_invoice', form(entries));
    expect(final.ok && final.body.settlesInvoiceId).toBe('inv_1');
    expect(final.ok && 'invoicedPct' in final.body).toBe(false);
  });

  it('AC3: a certificate of analysis sends its lots as the API takes them', () => {
    const built = confirmBody(
      'certificate_of_analysis',
      form({
        deliveryId: 'del_1',
        certificateNumber: 'GLN-COA-2019-0052',
        issuer: 'Glencore',
        issuedDate: '2019-01-10',
        stageId: 'qs_fa',
        lots: 'Lot 01: Ni 38.26%; Co 2.39%\nLot 02: Ni 38,10%',
      })
    );
    expect(built).toMatchObject({
      ok: true,
      body: {
        stageId: 'qs_fa',
        lots: [
          {
            lotNo: 1,
            elements: [
              { element: 'Ni', percentage: '38.26' },
              { element: 'Co', percentage: '2.39' },
            ],
          },
          { lotNo: 2, elements: [{ element: 'Ni', percentage: '38.10' }] },
        ],
      },
    });
  });

  it('AC4: a lot line that cannot be read is an error on the lots field and nothing is sent', () => {
    const built = confirmBody(
      'certificate_of_analysis',
      form({ deliveryId: 'del_1', lots: 'Lot 01: Ni 38.26%\nsomething else' })
    );
    expect(built.ok).toBe(false);
    expect(!built.ok && built.errors.lots).toContain('something else');
  });
});

describe('server errors on rows land on the row the user typed in', () => {
  const form = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };

  it('AC4: a blank row between filled metal lines keeps the error on the right line', () => {
    const entries = form({
      contractId: 'con_1',
      invoiceDate: '2019-01-10',
      postingDate: '2019-01-10',
      'line.0.element': 'Ni',
      'line.0.assayPct': '40',
      'line.2.element': 'Co',
      'line.2.assayPct': 'abc',
    });
    // The body holds two lines (Ni, Co): the server names the second one lines.1.
    expect(
      formErrors('final_invoice', entries, {
        'lines.1.assayPct': 'Must be a number',
        contractId: 'Unknown contract',
      })
    ).toEqual({ 'lines.2.assayPct': 'Must be a number', contractId: 'Unknown contract' });
  });

  it('AC4: a blank pricing row keeps the error on the pricing row the user filled', () => {
    const entries = form({
      'pricing.1.metalReferenceId': 'ref_ni',
      'pricing.1.payablePct': '200',
    });
    expect(
      formErrors('purchase_contract', entries, {
        'items.0.pricing.0.payablePct': 'At most 100',
      })
    ).toEqual({ 'items.0.pricing.1.payablePct': 'At most 100' });
  });

  it('AC3 the contract type starts from what was read and is empty when the contract does not make it clear', () => {
    const read = (value: string | null) =>
      prefillFor('purchase_contract', {
        ...fixtureResponse('purchase_contract'),
        contractType: { value, confidence: 0.9, evidence: null },
      }).contractType;
    expect(read('spot')).toBe('spot');
    expect(read(' Term ')).toBe('term');
    expect(read(null)).toBe('');
    expect(read('frame agreement')).toBe('');
  });
});
