import { describe, expect, it } from 'vitest';
import { publicationDays } from '../calendars/publication-days';
import { add, amount, toDecimalString, type Amount } from '../units/decimal';
import { splitQuantity } from './split';

const nickel = { weekdays: [1, 2, 3, 4, 5], holidays: ['2019-01-01'] };
const cobalt = { weekdays: [3, 5], holidays: ['2019-04-19'] };

const total = (parts: string[]): string =>
  toDecimalString(
    parts.reduce<Amount>((sum, p) => add(sum, amount(p)), amount('0')),
    5
  );

describe('split a pricing line into hedging lines', () => {
  it('AC1 Ni 355,000 kg over January 2019 gives 22 lines of 16,136.36 kg', () => {
    const days = publicationDays(nickel, '2019-01-01', '2019-01-31');
    const lines = splitQuantity('355000', days);
    expect(lines).toHaveLength(22);
    expect(lines.map((l) => l.quoteDay)).toEqual(days);
    expect(days[0]).toBe('2019-01-02'); // New Year's Day does not publish
    for (const line of lines) {
      expect(Number(line.quantityKg).toFixed(2)).toBe('16136.36');
    }
  });

  it('AC2 Co 35,500 kg over April 2019 gives 7 lines of 5,071.43 kg on 3, 5, 10, 12, 17, 24 and 26 April', () => {
    const days = publicationDays(cobalt, '2019-04-01', '2019-04-30');
    expect(days).toEqual([
      '2019-04-03',
      '2019-04-05',
      '2019-04-10',
      '2019-04-12',
      '2019-04-17',
      '2019-04-24',
      '2019-04-26',
    ]);
    const lines = splitQuantity('35500', days);
    expect(lines).toHaveLength(7);
    for (const line of lines) expect(Number(line.quantityKg).toFixed(2)).toBe('5071.43');
  });

  it('AC3 quantities sum exactly to the pricing line after 5-decimal rounding', () => {
    const days = publicationDays(nickel, '2019-01-01', '2019-01-31');
    const lines = splitQuantity('355000', days);
    expect(total(lines.map((l) => l.quantityKg))).toBe('355000.00000');
    // Each share is the equal share rounded to 5 decimals, give or take one unit of the last decimal.
    const equal = 355000 / 22;
    for (const line of lines)
      expect(Math.abs(Number(line.quantityKg) - equal)).toBeLessThan(0.00002);
    expect(
      total(
        splitQuantity('35500', publicationDays(cobalt, '2019-04-01', '2019-04-30')).map(
          (l) => l.quantityKg
        )
      )
    ).toBe('35500.00000');
    // Awkward totals and day counts still add up exactly, and negative (reversal) quantities too.
    for (const [kg, n] of [
      ['367639.72', 22],
      ['22629.258051', 7],
      ['0.00001', 3],
      ['-147055.89', 22],
      ['1', 1],
    ] as const) {
      const parts = splitQuantity(
        kg,
        Array.from({ length: n }, (_, i) => `d${i}`)
      );
      expect(total(parts.map((p) => p.quantityKg))).toBe(toDecimalString(amount(kg), 5));
    }
  });

  it('AC3 a split over no quote day is refused', () => {
    expect(() => splitQuantity('100', [])).toThrow(RangeError);
  });
});
