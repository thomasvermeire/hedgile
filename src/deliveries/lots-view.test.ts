import { describe, expect, it } from 'vitest';
import { amount } from '../units/decimal';
import { lot, lots } from './lots-fixtures';
import {
  containedKg,
  filterLots,
  liveFigures,
  metalColumns,
  NO_FILTERS,
  summarise,
  trimmed,
} from './lots-view';

describe('what the Lots screens work out in the browser', () => {
  it('AC5: live NDW = NWW × (1 − H2O %) in exact decimals, no float drift', () => {
    const live = liveFigures({ nww: '0.3', unit: 'kg', h2oPct: '10', ndwOverride: null });
    expect(live.ndwKg && trimmed(live.ndwKg)).toBe('0.27');
    const mt = liveFigures({ nww: '10', unit: 'mt', h2oPct: '12.5', ndwOverride: null });
    expect(mt.nwwKg && trimmed(mt.nwwKg)).toBe('10000');
    expect(mt.ndwKg && trimmed(mt.ndwKg)).toBe('8750');
  });

  it('AC5: no NDW while NWW or H2O is empty, not a number, or H2O is 100 or more; an override replaces the calculation', () => {
    expect(liveFigures({ nww: '', unit: 'kg', h2oPct: '8', ndwOverride: null }).ndwKg).toBeNull();
    expect(
      liveFigures({ nww: '100', unit: 'kg', h2oPct: 'x', ndwOverride: null }).ndwKg
    ).toBeNull();
    expect(
      liveFigures({ nww: '100', unit: 'kg', h2oPct: '100', ndwOverride: null }).ndwKg
    ).toBeNull();
    const over = liveFigures({ nww: '100', unit: 'kg', h2oPct: '8', ndwOverride: '90' });
    expect(over.ndwKg && trimmed(over.ndwKg)).toBe('90');
  });

  it('AC6: contained kg = NDW × % / 100', () => {
    expect(trimmed(containedKg(amount('23090.06'), '1.84') ?? amount('0'))).toBe('424.8571');
    expect(containedKg(null, '1')).toBeNull();
    expect(containedKg(amount('100'), '')).toBeNull();
  });

  it('AC2: the list totals are exact sums and H2O is weighted by NWW', () => {
    const s = summarise([
      lot({ nwwKg: '100', h2oPct: '10' }),
      lot({ id: 'b', nwwKg: '300', h2oPct: '6' }),
    ]);
    expect(s).toMatchObject({ count: 2, nwwKg: '400', h2oPct: '7.00' });
    expect(summarise([])).toMatchObject({ count: 0, nwwKg: '0', h2oPct: '—', metal: null });
  });

  it('AC2: the metal columns are the most common elements, ties in order of appearance', () => {
    expect(metalColumns(lots)).toEqual(['Ni', 'Co']);
    expect(metalColumns([])).toEqual([]);
  });

  it('AC2: the date range is inclusive and compares ISO dates', () => {
    const label = () => '';
    const days = (from: string, to: string) =>
      filterLots(lots, { ...NO_FILTERS, from, to }, label).map((l) => l.deliveryDate);
    expect(days('2026-12-03', '2026-12-03')).toEqual(['2026-12-03']);
    expect(days('', '2026-11-27')).toEqual(['2026-11-27']);
  });
});
