/**
 * Improvement 6b1d7e9b "Two-step match": the pure chain contract -> call-off -> delivery -> invoice on the
 * contract basis, the deviations per step pair, the tolerance band and double invoicing. Contract figures are
 * PC000001's: 355 mt contained Ni ±20 % (seller), typical analysis H2O 46 % (NWW), Ni 40 %, Co 4 % (NDW).
 */
import { describe, expect, it } from 'vitest';
import {
  calculateDeclared,
  NO_DECLARED_FIGURES,
  type DeclaredFigures,
} from '../deliveries/declared';
import { amount, mul, toDecimalString } from '../units/decimal';
import { twoStepMatch, type TwoStepInput, type TwoStepInvoice } from './two-step';

const item: NonNullable<TwoStepInput['item']> = {
  quantity: '355',
  unit: 'mt',
  tolerancePct: '20',
  toleranceOption: 'seller',
  quantityBasis: 'contained_metal',
  quantityBasisElement: 'Ni',
  quality: [
    { element: 'H2O', percentage: '46', basis: 'NWW' },
    { element: 'Ni', percentage: '40', basis: 'NDW' },
    { element: 'Co', percentage: '4', basis: 'NDW' },
  ],
};

function declared(quantity: string, h2oPct: string, ni: string): DeclaredFigures {
  const input = {
    quantity,
    unit: 'mt' as const,
    h2oPct,
    assays: [{ element: 'Ni', percentage: ni }],
  };
  return {
    ...NO_DECLARED_FIGURES,
    ...calculateDeclared(input),
    quantity,
    unit: 'mt',
    h2oPct,
    source: 'seller_declaration',
  };
}

/** An invoice with WMT, DMT (mt) and contained Ni (mt) as F9 stores them (kg). */
function invoice(
  id: string,
  wmt: string,
  dmt: string,
  ni: string,
  extra: Partial<TwoStepInvoice> = {}
): TwoStepInvoice {
  const kg = (mt: string) => toDecimalString(mul(amount(mt), amount('1000')));
  return {
    id,
    number: id.toUpperCase(),
    externalNumber: null,
    kind: 'provisional',
    invoiceDate: '2018-12-20',
    nwwKg: kg(wmt),
    ndwKg: kg(dmt),
    printed: null,
    lines: [{ element: 'Ni', containedKg: kg(ni) }],
    ...extra,
  };
}

const base = (over: Partial<TwoStepInput> = {}): TwoStepInput => ({
  invoice: invoice('pi_1', '1000', '520', '201.24'),
  contractNumber: 'PC000001',
  item,
  callOff: {
    number: 'PC000001/01',
    quantity: '355',
    unit: 'mt',
    quantityBasis: 'contained_metal',
    quantityBasisElement: 'Ni',
  },
  delivery: { number: 'PC000001/01/1', declared: declared('1000', '48', '38.7') },
  lots: [],
  finalAnalyses: [],
  otherInvoices: [],
  tolerancePct: 2,
  ...over,
});

const stepOf = (m: ReturnType<typeof twoStepMatch>, key: string) =>
  m.steps.find((s) => s.key === key);
const pairOf = (m: ReturnType<typeof twoStepMatch>, from: string) =>
  m.pairs.find((p) => p.from === from);

describe('two-step match (improvement 6b1d7e9b)', () => {
  it('AC1 a provisional invoice is matched against the declared figures and a final invoice against the lots and FA, each naming its source', () => {
    const provisional = twoStepMatch(base());
    expect(provisional.source).toBe('declared');
    expect(provisional.sourceText).toBe(
      'Declared figures of delivery PC000001/01/1 (Seller declaration)'
    );
    expect(stepOf(provisional, 'delivery')?.values['wmt']).toBe('1000.00000');

    const final = twoStepMatch(
      base({
        invoice: invoice('fi_1', '1010', '525.2', '204.828', { kind: 'final' }),
        lots: [
          {
            id: 'lot_1',
            nwwKg: '600000',
            ndwKg: '312000',
            elements: [{ element: 'Ni', percentage: '38', kg: '118560' }],
          },
          {
            id: 'lot_2',
            nwwKg: '410000',
            ndwKg: '213200',
            elements: [{ element: 'Ni', percentage: '39', kg: '83148' }],
          },
        ],
        // only lot 1 has its FA: 312 x 39 % = 121.68 mt; lot 2 keeps its own 83.148 mt
        finalAnalyses: [
          { lotId: 'lot_1', elements: [{ element: 'Ni', percentage: '39', basis: 'NDW' }] },
        ],
      })
    );
    expect(final.source).toBe('lots');
    expect(final.sourceText).toMatch(
      /^Lots of delivery PC000001\/01\/1 \(2 lots\) with the final analysis \(FA\) of 1 of 2; the metal content recorded on the lot for the others/
    );
    expect(stepOf(final, 'delivery')).toMatchObject({
      label: 'Delivery (lots)',
      values: { wmt: '1010.00000', dmt: '525.20000', h2o: '48.00000', 'el:Ni': '204.82800' },
    });
    expect(pairOf(final, 'delivery')?.flagged).toBe(0);
  });

  it('AC2 every step is converted to the contract basis (contained Ni) and shown as a chain', () => {
    const m = twoStepMatch(
      base({
        // a call-off stated on wet weight: 1,700 WMT x 54 % dry x 40 % Ni = 367.2 mt Ni
        callOff: {
          number: 'PC000001/01',
          quantity: '1700',
          unit: 'mt',
          quantityBasis: 'wet_product',
          quantityBasisElement: null,
        },
      })
    );
    expect(m.basis).toEqual({
      basis: 'contained_metal',
      element: 'Ni',
      label: 'Ni',
      unit: 'mt',
    });
    expect(m.steps.map((s) => [s.key, s.reference, s.basisQuantity])).toEqual([
      ['contract', 'PC000001', '355.00000'],
      ['callOff', 'PC000001/01', '367.20000'],
      ['delivery', 'PC000001/01/1', '201.24000'],
      ['invoice', 'PI_1', '201.24000'],
    ]);
    // the contract's other figures come from its typical analysis: DMT 355 / 40 %, WMT DMT / 54 %, Co 4 %
    expect(stepOf(m, 'contract')).toMatchObject({
      stated: '355 mt contained Ni',
      values: { wmt: '1643.51852', h2o: '46.00000', dmt: '887.50000', 'el:Ni': '355.00000' },
      derived: ['wmt', 'h2o', 'dmt'],
    });
    expect(stepOf(m, 'callOff')).toMatchObject({
      stated: '1700 mt WMT',
      values: { wmt: '1700.00000', dmt: '918.00000', 'el:Ni': '367.20000' },
      note: "Converted from the call-off's own basis with the contract item's typical analysis.",
    });
    expect(stepOf(m, 'callOff')?.derived).toContain('el:Ni');
    expect(m.pairs.map((p) => p.label)).toEqual([
      'Contract → Call-off',
      'Call-off → Delivery (declared)',
      'Delivery (declared) → Provisional invoice',
    ]);
  });

  it('AC2 a WMT contract shows the chain in WMT and Co in lb', () => {
    const m = twoStepMatch(
      base({
        item: {
          ...item,
          quantity: '1000',
          quantityBasis: 'wet_product',
          quantityBasisElement: null,
        },
        invoice: invoice('pi_1', '1000', '520', '201.24', {
          lines: [
            { element: 'Ni', containedKg: '201240' },
            { element: 'Co', containedKg: '13000' },
          ],
        }),
      })
    );
    expect(m.basis.label).toBe('WMT');
    expect(m.measures.map((x) => [x.key, x.unit])).toEqual([
      ['wmt', 'mt'],
      ['h2o', '%'],
      ['dmt', 'mt'],
      ['el:Ni', 'mt'],
      ['el:Co', 'lb'],
    ]);
    // 13 t Co = 28,660.09406 lb with 2.20462262
    expect(stepOf(m, 'invoice')?.values['el:Co']).toBe('28660.09406');
    expect(m.band?.text).toBe('1000 mt WMT, within 800–1200 mt (+0% vs 1000)');
  });

  it('AC3 each step pair shows the deviation, absolute and in %, per WMT, H2O, DMT and element, flagged only strictly above the tolerance', () => {
    // invoice WMT 1,020 against 1,000 declared: +2 % exactly
    const at = twoStepMatch(base({ invoice: invoice('pi_1', '1020', '530.4', '205.2648') }));
    const rows = pairOf(at, 'delivery')?.rows ?? [];
    expect(rows.map((r) => [r.key, r.from, r.to, r.difference, r.deviationPct, r.status])).toEqual([
      ['wmt', '1000.00000', '1020.00000', '20.00000', '2.00000', 'ok'],
      ['h2o', '48.00000', '48.00000', '0.00000', '0.00000', 'ok'],
      ['dmt', '520.00000', '530.40000', '10.40000', '2.00000', 'ok'],
      ['el:Ni', '201.24000', '205.26480', '4.02480', '2.00000', 'ok'],
    ]);
    expect(rows.find((r) => r.key === 'el:Ni')?.basis).toBe(true);

    const above = twoStepMatch(
      base({ invoice: invoice('pi_1', '1020', '530.4', '205.2648'), tolerancePct: 1.99 })
    );
    expect(
      pairOf(above, 'delivery')
        ?.rows.filter((r) => r.status === 'flagged')
        .map((r) => r.key)
    ).toEqual(['wmt', 'dmt', 'el:Ni']);
    // contract 355 -> call-off 355: nothing; call-off 355 -> declared 201.24 Ni: far above
    expect(pairOf(above, 'contract')?.flagged).toBe(0);
    expect(pairOf(above, 'callOff')?.rows.find((r) => r.key === 'el:Ni')).toMatchObject({
      difference: '-153.76000',
      deviationPct: '-43.31268',
      status: 'flagged',
    });
    expect(above.flagged).toBe(
      above.pairs.reduce((n, p) => n + p.flagged, 0) + (above.band?.within === false ? 1 : 0)
    );
  });

  it('AC4 the invoiced quantity is placed in the contract tolerance band (at a limit is within)', () => {
    const gln = twoStepMatch(
      base({ invoice: invoice('pi_1', '1826.872', '949.97344', '367.63972') })
    );
    expect(gln.band).toMatchObject({
      min: '284',
      max: '426',
      invoiced: '367.63972',
      within: true,
      text: '367.63972 mt Ni, within 284–426 mt (+3.56% vs 355)',
    });
    expect(
      twoStepMatch(base({ invoice: invoice('pi_1', '2000', '1040', '426') })).band?.within
    ).toBe(true);
    const over = twoStepMatch(base({ invoice: invoice('pi_1', '2000', '1040', '426.00001') }));
    expect(over.band?.within).toBe(false);
    expect(over.band?.text).toBe('426.00001 mt Ni, outside 284–426 mt (+20% vs 355)');
  });

  it('AC5 quantity on other provisional invoices of the delivery is subtracted; no flag while the total stays within the declared quantity', () => {
    const m = twoStepMatch(
      base({
        invoice: invoice('pi_2', '600', '312', '120.744', { externalNumber: 'GLN-2' }),
        otherInvoices: [
          invoice('pi_1', '400', '208', '80.496', { externalNumber: 'GLN-1' }),
          // the invoice itself, as a delivery read returns it, is left out
          invoice('pi_2', '600', '312', '120.744', { externalNumber: 'GLN-2' }),
        ],
      })
    );
    const delivery = stepOf(m, 'delivery');
    expect(delivery?.alreadyInvoiced).toMatchObject({ wmt: '400.00000', 'el:Ni': '80.49600' });
    expect(delivery?.net).toMatchObject({
      wmt: '600.00000',
      dmt: '312.00000',
      'el:Ni': '120.74400',
    });
    expect(delivery?.basisQuantity).toBe('120.74400');
    expect(pairOf(m, 'delivery')?.flagged).toBe(0);
    expect(m.doubleInvoicing).toMatchObject({
      checked: true,
      flagged: false,
      invoicedTotal: '201.24000',
      declared: '201.24000',
      limit: '205.26480',
      text: 'No double invoicing on delivery PC000001/01/1.',
    });
  });

  it('AC5 double invoicing: the same vendor number twice, more than declared plus tolerance, or a second final invoice', () => {
    const twice = twoStepMatch(
      base({
        invoice: invoice('pi_2', '100', '52', '20.124', { externalNumber: 'GLN-PI-2018-0412' }),
        otherInvoices: [
          invoice('pi_1', '1000', '520', '201.24', { externalNumber: ' gln-pi-2018-0412 ' }),
        ],
      })
    );
    expect(twice.doubleInvoicing.flagged).toBe(true);
    expect(twice.doubleInvoicing.others[0]?.duplicateOf).toBe('the same vendor invoice number');
    // 201.24 + 20.124 = 221.364 > 201.24 x 1.02 = 205.2648
    expect(twice.doubleInvoicing.reasons).toEqual([
      ' gln-pi-2018-0412  has the same vendor invoice number as this invoice.',
      'The provisional invoices of delivery PC000001/01/1 together invoice 221.364 mt Ni, more than the 201.24 declared plus 2%.',
    ]);
    expect(twice.flagged).toBeGreaterThanOrEqual(1);

    const final = twoStepMatch(
      base({
        invoice: invoice('fi_2', '1000', '520', '201.24', { kind: 'final' }),
        lots: [{ id: 'lot_1', nwwKg: '1000000', ndwKg: '520000', elements: [] }],
        otherInvoices: [
          invoice('fi_1', '990', '515', '200', { kind: 'final' }),
          invoice('pi_1', '1000', '520', '201.24'),
        ],
      })
    );
    expect(final.doubleInvoicing.others.map((o) => o.id)).toEqual(['fi_1']);
    expect(final.doubleInvoicing.reasons).toEqual([
      'Delivery PC000001/01/1 is already invoiced finally on FI_1.',
    ]);
    // a final invoice is never reduced by the provisional ones (they are settled in money)
    expect(stepOf(final, 'delivery')?.net).toBeNull();
  });

  it('AC6 no delivery, no declared figures or no lots: the step says so instead of showing zeros', () => {
    const none = twoStepMatch(base({ delivery: null, callOff: null }));
    expect(stepOf(none, 'delivery')?.missing).toBe('No delivery is linked to this invoice.');
    expect(Object.values(stepOf(none, 'delivery')?.values ?? {})).toEqual([null, null, null, null]);
    expect(pairOf(none, 'delivery')).toMatchObject({
      missing: 'No delivery is linked to this invoice.',
      flagged: 0,
    });
    expect(pairOf(none, 'delivery')?.rows.every((r) => r.status === 'not_comparable')).toBe(true);
    expect(none.doubleInvoicing.text).toBe(
      'No delivery is linked: other invoices of the delivery cannot be looked for.'
    );

    const undeclared = twoStepMatch(
      base({ delivery: { number: 'PC000001/01/1', declared: NO_DECLARED_FIGURES } })
    );
    expect(stepOf(undeclared, 'delivery')?.missing).toBe(
      'Delivery PC000001/01/1 has no declared figures.'
    );
    expect(stepOf(undeclared, 'delivery')?.basisQuantity).toBeNull();

    const noLots = twoStepMatch(
      base({ invoice: invoice('fi_1', '1000', '520', '201.24', { kind: 'final' }) })
    );
    expect(stepOf(noLots, 'delivery')?.missing).toBe('Delivery PC000001/01/1 has no lots yet.');
    expect(pairOf(noLots, 'callOff')?.missing).toBe('Delivery PC000001/01/1 has no lots yet.');
  });
});
