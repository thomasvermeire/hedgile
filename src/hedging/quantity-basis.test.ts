import { describe, expect, it } from 'vitest';
import { exposureRange, containedMetalKg } from './quantity-basis';

const ta = { waterPct: '0.46', metalBasis: 'NDW' as const };

describe('contained metal by quantity basis (100 %, no payable %)', () => {
  it('S-AC2: 355 mt contained Ni is used as is, 355,000 kg (no payable %)', () => {
    expect(
      containedMetalKg({
        quantityKg: '355000',
        basis: 'contained_metal',
        basisElement: 'Ni',
        element: 'Ni',
        metalPct: '0.4',
        ...ta,
      })
    ).toBe('355000.00000');
  });

  it('B-AC1 / B-AC6: 355,000 kg Ni, Ni 40 %, Co 4 % gives 35,500 kg contained Co, no payable %', () => {
    expect(
      containedMetalKg({
        quantityKg: '355000',
        basis: 'contained_metal',
        basisElement: 'Ni',
        element: 'Co',
        metalPct: '0.04',
        basisElementPct: '0.4',
        basisElementBasis: 'NDW',
        ...ta,
      })
    ).toBe('35500.00000');
  });

  it('S-AC3: wet basis, 1,000 mt WMT at 46 % H2O and 40 % Ni (NDW) is 216 mt', () => {
    expect(
      containedMetalKg({
        quantityKg: '1000000',
        basis: 'wet_product',
        element: 'Ni',
        metalPct: '0.4',
        ...ta,
      })
    ).toBe('216000.00000');
  });

  it('S-AC3: dry basis, 1,000 mt DMT at 40 % Ni is 400 mt, no moisture deduction', () => {
    expect(
      containedMetalKg({
        quantityKg: '1000000',
        basis: 'dry_product',
        element: 'Ni',
        metalPct: '0.4',
        ...ta,
      })
    ).toBe('400000.00000');
  });

  it('S-AC1: no basis keeps the old figure', () => {
    expect(
      containedMetalKg({
        quantityKg: '1643518.51852',
        basis: null,
        element: 'Ni',
        metalPct: '0.4',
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
