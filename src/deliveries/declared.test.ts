import { describe, expect, it } from 'vitest';
import { amount, mul, roundTo, toDecimalString } from '../units/decimal';
import { calculateDeclared, declaredInput, outturn } from './declared';
import { deliveryInput } from './deliveries';

/** PC000001 as declared: 1,826.87200 WMT, H2O 48.00 %, Ni 38.70 %, Co 2.50 %. */
const reference = {
  quantity: '1826.87200',
  unit: 'mt' as const,
  h2oPct: '48.00',
  assays: [
    { element: 'Ni', percentage: '38.70' },
    { element: 'Co', percentage: '2.50' },
  ],
};

describe('declared figures of a delivery (pure)', () => {
  it('AC2 the reference gives 949.97344 DMT, Ni 367.63972 mt and Co 52,358.32336 lb', () => {
    const f = calculateDeclared(reference, { Ni: 'mt', Co: 'lb' });
    expect(f.wmt).toBe('1826.87200');
    expect(f.dmt).toBe('949.97344');
    expect(f.nwwKg).toBe('1826872.00000');
    expect(f.ndwKg).toBe('949973.44000');
    expect(f.assays).toEqual([
      { element: 'Ni', percentage: '38.70', kg: '367639.72128', quantity: '367.63972', unit: 'mt' },
      { element: 'Co', percentage: '2.50', kg: '23749.33600', quantity: '52358.32336', unit: 'lb' },
    ]);
  });

  it('AC2 Co in lb uses the app factor 2.20462262 and rounds once: 949.97344 dmt x 2.5 % x 1000 x 2.20462262', () => {
    const exact = mul(
      mul(mul(amount('949.97344'), amount('0.025')), amount('1000')),
      amount('2.20462262')
    );
    expect(toDecimalString(roundTo(exact, 5), 5)).toBe('52358.32336');
  });

  it('AC2 an element defaults to mt; without H2O there is no DMT and no contained metal (null, not 0)', () => {
    const f = calculateDeclared({ ...reference, h2oPct: null });
    expect(f.wmt).toBe('1826.87200');
    expect(f.dmt).toBeNull();
    expect(f.ndwKg).toBeNull();
    expect(f.assays.map((a) => [a.kg, a.quantity, a.unit])).toEqual([
      [null, null, 'mt'],
      [null, null, 'mt'],
    ]);
    const none = calculateDeclared({ quantity: null, unit: null, h2oPct: '48', assays: [] });
    expect(none).toMatchObject({ nwwKg: null, ndwKg: null, wmt: null, dmt: null });
  });

  it('AC1 the declared input keeps unknown fields null and checks unit, elements and moisture', () => {
    const parsed = declaredInput.parse({ declaredQuantity: '', declaredH2oPct: '' });
    expect(parsed).toMatchObject({
      declaredQuantity: null,
      declaredH2oPct: null,
      declaredAssays: [],
    });
    const delivery = deliveryInput.parse({ callOffId: 'co_1', deliveryDate: '2018-12-13' });
    expect(delivery.declaredQuantity ?? null).toBeNull();
    expect(declaredInput.safeParse({ declaredQuantity: '10' }).success).toBe(false);
    expect(
      declaredInput.safeParse({
        declaredAssays: [
          { element: 'Ni', percentage: '1' },
          { element: 'Ni', percentage: '2' },
        ],
      }).success
    ).toBe(false);
    expect(
      declaredInput.safeParse({ declaredAssays: [{ element: 'H2O', percentage: '10' }] }).success
    ).toBe(false);
    expect(
      declaredInput.safeParse({
        declaredSource: 'bill_of_lading',
        declaredQuantity: '1',
        declaredUnit: 'mt',
      }).success
    ).toBe(true);
    expect(declaredInput.safeParse({ declaredSource: 'rumour' }).success).toBe(false);
  });

  it('AC4 outturn: declared vs the sum of the lots for WMT, DMT and each element, absolute and in %', () => {
    const declared = {
      ...reference,
      assays: calculateDeclared(reference, { Ni: 'mt', Co: 'lb' }).assays,
    };
    const rows = outturn(declared, {
      lots: 2,
      nwwKg: '1800000',
      ndwKg: '954000',
      elements: [
        { element: 'Ni', kg: '370000' },
        { element: 'Co', kg: '23000' },
        { element: 'Cu', kg: '100' },
      ],
    });
    expect(rows).toEqual([
      {
        key: 'wmt',
        label: 'WMT',
        unit: 'mt',
        declared: '1826.87200',
        lots: '1800.00000',
        difference: '-26.87200',
        differencePct: '-1.47093',
      },
      {
        key: 'dmt',
        label: 'DMT',
        unit: 'mt',
        declared: '949.97344',
        lots: '954.00000',
        difference: '4.02656',
        differencePct: '0.42386',
      },
      {
        key: 'kg:Ni',
        label: 'Ni',
        unit: 'mt',
        declared: '367.63972',
        lots: '370.00000',
        difference: '2.36028',
        differencePct: '0.64201',
      },
      {
        key: 'kg:Co',
        label: 'Co',
        unit: 'lb',
        declared: '52358.32336',
        lots: '50706.32026',
        difference: '-1652.00310',
        differencePct: '-3.15519',
      },
      // An element only the lots have: no declared figure, so no difference (null, not 0).
      {
        key: 'kg:Cu',
        label: 'Cu',
        unit: 'mt',
        declared: null,
        lots: '0.10000',
        difference: null,
        differencePct: null,
      },
    ]);
  });

  it('AC4 there is no outturn before the delivery has lots', () => {
    expect(
      outturn({ ...reference, assays: [] }, { lots: 0, nwwKg: '0', ndwKg: '0', elements: [] })
    ).toBeNull();
  });
});
