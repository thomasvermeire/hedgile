import { describe, expect, it } from 'vitest';
import { exposureRange, payableMetalKg } from './quantity-basis';

const ta = { waterPct: '0.46', metalBasis: 'NDW' as const };

describe('payable metal by quantity basis', () => {
  it('AC1 contained metal: 355 mt contained Ni at payable 90 % is 319.5 mt payable', () => {
    expect(
      payableMetalKg({
        quantityKg: '355000',
        basis: 'contained_metal',
        basisElement: 'Ni',
        element: 'Ni',
        metalPct: '0.4',
        payablePct: '0.9',
        ...ta,
      })
    ).toBe('319500.00000');
  });

  it('AC1 contained metal: another metal of the item is derived through the typical analysis ratio', () => {
    expect(
      payableMetalKg({
        quantityKg: '355000',
        basis: 'contained_metal',
        basisElement: 'Ni',
        element: 'Co',
        metalPct: '0.04',
        basisElementPct: '0.4',
        basisElementBasis: 'NDW',
        payablePct: '0.5',
        ...ta,
      })
    ).toBe('17750.00000');
  });

  it('AC1 wet product: 1,000 mt WMT at 46 % H2O and 40 % Ni (NDW) payable 90 % is 194.4 mt', () => {
    expect(
      payableMetalKg({
        quantityKg: '1000000',
        basis: 'wet_product',
        element: 'Ni',
        metalPct: '0.4',
        payablePct: '0.9',
        ...ta,
      })
    ).toBe('194400.00000');
  });

  it('AC1 dry product: 1,000 mt DMT at 40 % Ni payable 90 % is 360 mt, no moisture deduction', () => {
    expect(
      payableMetalKg({
        quantityKg: '1000000',
        basis: 'dry_product',
        element: 'Ni',
        metalPct: '0.4',
        payablePct: '0.9',
        ...ta,
      })
    ).toBe('360000.00000');
  });

  it('AC3 no basis: contained metal as before, the payable % is not applied', () => {
    expect(
      payableMetalKg({
        quantityKg: '1643518.51852',
        basis: null,
        element: 'Ni',
        metalPct: '0.4',
        payablePct: '0.7',
        ...ta,
      })
    ).toBe('355000.00000');
  });
});

describe('tolerance range', () => {
  it('AC2 min and max are expected x (1 - tol%) and x (1 + tol%)', () => {
    expect(exposureRange('319500.00000', '10')).toEqual({
      expectedKg: '319500.00000',
      minKg: '287550.00000',
      maxKg: '351450.00000',
      tolerancePct: '10',
    });
  });

  it('AC2 a null or zero tolerance gives min = max = expected', () => {
    for (const tol of [null, '0']) {
      const r = exposureRange('319500', tol);
      expect([r.minKg, r.maxKg]).toEqual(['319500.00000', '319500.00000']);
    }
  });
});
