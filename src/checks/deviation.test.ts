import { describe, expect, it } from 'vitest';
import { exceedsTolerance } from '../parameters/registry';
import { amount } from '../units/decimal';
import { deviation, deviationText, exceeds, formatDeviation, toleranceAmount } from './deviation';

const a = amount;

describe('exact deviation', () => {
  it('is signed, relative to the expected value, in percent', () => {
    expect(deviationText(a('100'), a('111.2'))).toBe('11.20000');
    expect(deviationText(a('100'), a('90'))).toBe('-10.00000');
    expect(deviationText(a('-50'), a('-60'))).toBe('-20.00000');
  });

  it('is undefined only for a zero expectation with a non-zero actual', () => {
    expect(deviation(a('0'), a('0'))).toEqual(a('0'));
    expect(deviation(a('0'), a('1'))).toBeNull();
    expect(deviationText(a('0'), a('1'))).toBeNull();
  });

  it('rounds the text once, half up, at the end', () => {
    // 1826872 / 1643518.52 - 1 = 11.15616...%
    expect(deviationText(a('1643518.52'), a('1826872'))).toBe('11.15616');
    expect(deviationText(a('355000'), a('367639.72'))).toBe('3.56048');
  });
});

describe('exceeds', () => {
  it('flags only a deviation strictly above the tolerance, either way', () => {
    const five = toleranceAmount(5);
    expect(exceeds(a('100'), a('105'), five)).toBe(false);
    expect(exceeds(a('100'), a('95'), five)).toBe(false);
    expect(exceeds(a('100'), a('105.00001'), five)).toBe(true);
    expect(exceeds(a('100'), a('94.99999'), five)).toBe(true);
  });

  it('agrees with the parameters rule exceedsTolerance', () => {
    for (const [expected, actual, tolerance] of [
      [100, 105, 5],
      [100, 105.01, 5],
      [200, 210, 5],
      [100, 103, 2.5],
      [0, 0, 5],
      [0, 0.001, 5],
    ] as const) {
      expect(exceeds(a(String(expected)), a(String(actual)), toleranceAmount(tolerance))).toBe(
        exceedsTolerance(expected, actual, tolerance)
      );
    }
  });

  it('flags an undefined deviation', () => {
    expect(exceeds(a('0'), a('0.001'), toleranceAmount(100))).toBe(true);
  });
});

describe('formatDeviation', () => {
  it('shows one decimal from 1% and three below, with a sign', () => {
    expect(formatDeviation('11.15600')).toBe('+11.2%');
    expect(formatDeviation('3.56000')).toBe('+3.6%');
    expect(formatDeviation('-10.00000')).toBe('-10%');
    expect(formatDeviation('0.01370')).toBe('+0.014%');
    expect(formatDeviation('-0.00231')).toBe('-0.002%');
    expect(formatDeviation('0.00000')).toBe('0%');
    expect(formatDeviation(null)).toBe('n/a');
  });
});
