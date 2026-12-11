import { describe, expect, it } from 'vitest';
import { add, amount, equals, toDecimalString } from '../units/decimal';
import { DEFAULT_QUANTITY_DECIMALS, displayQuantities, displayQuantity } from './display-quantity';

/** 22 Ni lines as the split stores them (cumulative rounding at 5 decimals of 355,000 kg / 22). */
function niLines(): { quantityKg: string; group: string }[] {
  const total = 355000n * 100000n;
  const out: { quantityKg: string; group: string }[] = [];
  let before = 0n;
  for (let i = 1; i <= 22; i++) {
    const cumulative = (total * BigInt(i) * 2n + 22n) / 44n; // half up
    const kg = cumulative - before;
    before = cumulative;
    out.push({ quantityKg: toDecimalString({ num: kg, den: 100000n }, 5), group: 'pl_ni' });
  }
  return out;
}

const sum = (values: readonly string[]) =>
  values.reduce((acc, v) => add(acc, amount(v)), amount('0'));

describe('display quantities', () => {
  it('AC2 a kg quantity shows the chosen decimals with thousands separators (default 3, to the gram)', () => {
    expect(DEFAULT_QUANTITY_DECIMALS).toBe(3);
    expect(displayQuantity('355000.00000', 3)).toBe('355,000.000');
    expect(displayQuantity('35500.00000', 3)).toBe('35,500.000');
    expect(displayQuantity('16136.36364', 3)).toBe('16,136.364');
    expect(displayQuantity('16136.36364', 0)).toBe('16,136');
    expect(displayQuantity('-16136.3635', 3)).toBe('-16,136.364');
  });

  it('AC3 display rounding never changes the stored quantity text it is given', () => {
    const lines = niLines();
    const before = lines.map((l) => l.quantityKg);
    displayQuantities(lines, 3);
    expect(lines.map((l) => l.quantityKg)).toEqual(before);
    expect(before.every((q) => /^\d+\.\d{5}$/.test(q))).toBe(true);
    expect(toDecimalString(sum(before), 5)).toBe('355000.00000');
  });

  it('AC4 the shown lines add up exactly to the shown total; the last line takes the remainder (Ni Jan 2019)', () => {
    const shown = displayQuantities(niLines(), 3);
    expect(shown.lines.slice(0, 21)).toEqual(Array<string>(21).fill('16136.364'));
    expect(shown.lines[21]).toBe('16136.356');
    expect(shown.total).toBe('355000.000');
    expect(equals(sum(shown.lines), amount(shown.total))).toBe(true);
  });

  it('AC4 each group (pricing line) takes its own remainder and the total is the sum of the groups', () => {
    const co = Array.from({ length: 7 }, (_, i) => ({
      quantityKg: i < 6 ? '5071.42857' : '5071.42858',
      group: 'pl_co',
    }));
    const shown = displayQuantities([...niLines(), ...co], 3);
    expect(shown.lines[21]).toBe('16136.356');
    expect(shown.lines.slice(22, 28)).toEqual(Array<string>(6).fill('5071.429'));
    expect(shown.lines[28]).toBe('5071.426');
    expect(shown.total).toBe('390500.000');
    expect(equals(sum(shown.lines), amount(shown.total))).toBe(true);
  });

  it('AC4 reversals and lines without a group still add up, also at 0 decimals', () => {
    const lines = [
      { quantityKg: '1000.4' },
      { quantityKg: '-1000.4' },
      { quantityKg: '500.6' },
      { quantityKg: '0.6' },
    ];
    const shown = displayQuantities(lines, 0);
    expect(shown.lines).toEqual(['1000', '-1000', '501', '0']);
    expect(shown.total).toBe('501');
    expect(equals(sum(shown.lines), amount(shown.total))).toBe(true);
    expect(displayQuantities([], 3)).toEqual({ lines: [], total: '0.000' });
  });
});
