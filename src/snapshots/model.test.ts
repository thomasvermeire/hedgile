import { describe, expect, it } from 'vitest';
import { amount, sub, toDecimalString } from '../units/decimal';
import {
  attribute,
  defaultWaterfallChoice,
  drivers,
  snapshotValue,
  sumBars,
  waterfallChoiceError,
  type SnapshotEvent,
  type SnapshotInputs,
} from './model';

const sources = { quantity: 'test', quality: 'test', price: 'test' };

/** A: 1,000 t wet at 40 % moisture, Ni 40 % / 70 % payable at 10 USD per kg, S&H 80 per WMT, 1,000 fixed. */
const A: SnapshotInputs = {
  nwwKg: '1000000',
  h2oPct: '40',
  penalties: '0',
  metals: [{ element: 'Ni', assayPct: '40', payablePct: '70', priceKg: '10' }],
  charges: [{ code: 'S&H', amountPerWmt: '80' }],
  fixedCosts: '1000',
  freightReimbursement: '0',
  sources,
};

/** B: every driver moved: 1,200 t at 50 % moisture, Ni 38 % / 75 % payable at 12 USD per kg, S&H 90. */
const B: SnapshotInputs = {
  nwwKg: '1200000',
  h2oPct: '50',
  penalties: '0',
  metals: [{ element: 'Ni', assayPct: '38', payablePct: '75', priceKg: '12' }],
  charges: [{ code: 'S&H', amountPerWmt: '90' }],
  fixedCosts: '1000',
  freightReimbursement: '0',
  sources,
};

describe('value of a snapshot', () => {
  it('AC1: splits the value into metal and non-metal from its inputs', () => {
    // NDW 600,000 kg; Ni 240,000 kg; payable 168,000 kg at 10 = 1,680,000; charges 80,000 + fixed 1,000
    expect(snapshotValue(A)).toEqual({
      metalValue: '1680000.00',
      nonMetalValue: '-81000.00',
      totalValue: '1599000.00',
    });
  });
});

describe('attribution between two snapshots', () => {
  it('AC2: attributes quantity, quality, market price and pricing conditions, in that order, one driver at a time', () => {
    const { bars } = attribute(A, B);
    expect(bars.map((b) => b.driver)).toEqual([...drivers]);
    expect(drivers).toEqual(['quantity', 'quality', 'market', 'conditions']);
    // Quantity first: only the wet weight moves, at the start quality, price and conditions
    // (NDW 720,000 kg: metal 2,016,000; charges 96,000 + 1,000 fixed).
    expect(bars[0]).toMatchObject({
      metal: '336000.00',
      nonMetal: '-16000.00',
      total: '320000.00',
    });
    // Quality second, at the start price and conditions: moisture 50 % and Ni 38 % (NDW 600,000 kg).
    expect(bars[1]).toMatchObject({ metal: '-420000.00', nonMetal: '0.00', total: '-420000.00' });
    // Market price third, at the start payable %: 12 instead of 10 USD per kg.
    expect(bars[2]).toMatchObject({ metal: '319200.00', nonMetal: '0.00', total: '319200.00' });
    // Pricing conditions last: payable 75 % and S&H 90 per WMT, on the new quantity.
    expect(bars[3]).toMatchObject({
      metal: '136800.00',
      nonMetal: '-12000.00',
      total: '124800.00',
    });
  });

  it('AC2: the order matters: the same move measured in another order would give other bars', () => {
    // Market price alone (at the start quantity and quality) would be 10 → 12 on 168,000 kg = 336,000,
    // but the fixed order values it at the new quality: 319,200.
    const priceOnly = attribute(A, { ...A, metals: [{ ...A.metals[0]!, priceKg: '12' }] });
    expect(priceOnly.bars[2]?.total).toBe('336000.00');
    expect(attribute(A, B).bars[2]?.total).toBe('319200.00');
  });

  it('AC2: each bar lists the inputs behind it, from the start and to the end value', () => {
    const { bars } = attribute(A, B);
    const byDriver = Object.fromEntries(bars.map((b) => [b.driver, b.inputs]));
    expect(byDriver.quantity).toEqual([
      { name: 'NWW', from: '1000000', to: '1200000', unit: 'kg' },
    ]);
    expect(byDriver.quality).toEqual(
      expect.arrayContaining([
        { name: 'Moisture', from: '40', to: '50', unit: '% of NWW' },
        { name: 'Ni assay', from: '40', to: '38', unit: '% of NDW' },
      ])
    );
    expect(byDriver.market).toEqual([
      { name: 'Ni price', from: '10', to: '12', unit: 'USD per kg' },
    ]);
    expect(byDriver.conditions).toEqual(
      expect.arrayContaining([
        { name: 'Ni payable', from: '70', to: '75', unit: '%' },
        { name: 'S&H per WMT', from: '80', to: '90' },
      ])
    );
  });

  const pairs: [string, SnapshotInputs, SnapshotInputs][] = [
    ['every driver moved', A, B],
    [
      'awkward fractions (moisture and assay with many decimals)',
      { ...A, nwwKg: '1234567.891', h2oPct: '37.12345' },
      {
        ...B,
        nwwKg: '1822932',
        h2oPct: '48.06',
        metals: [{ element: 'Ni', assayPct: '38.26', payablePct: '70', priceKg: '11.454545' }],
        charges: [{ code: 'S&H', amountPerWmt: '80' }],
      },
    ],
    [
      'a second metal and a new charge appear',
      A,
      {
        ...B,
        metals: [
          ...B.metals,
          { element: 'Co', assayPct: '2.39', payablePct: '46', priceKg: '33.32142857' },
        ],
        charges: [...B.charges, { code: 'TC', amountPerWmt: '35' }],
        freightReimbursement: '250.555',
        penalties: '12.345',
      },
    ],
    ['nothing changed', A, A],
    ['value falls', B, A],
  ];

  it.each(pairs)('AC3: the bars add up exactly to the total change (%s)', (_name, from, to) => {
    const attribution = attribute(from, to);
    const fromTotal = amount(snapshotValue(from).totalValue);
    const toTotal = amount(snapshotValue(to).totalValue);
    const expected = toDecimalString(sub(toTotal, fromTotal), 2);
    expect(attribution.totalChange).toBe(expected);
    expect(sumBars(attribution.bars)).toBe(expected);
    expect(attribution.from.totalValue).toBe(snapshotValue(from).totalValue);
    expect(attribution.to.totalValue).toBe(snapshotValue(to).totalValue);
  });

  it('AC3: the metal and the non-metal bars add up to the change of each part', () => {
    const attribution = attribute(A, B);
    const cents = (text: string) => BigInt(text.replace('.', ''));
    const sumOf = (key: 'metal' | 'nonMetal') =>
      attribution.bars.reduce((sum, b) => sum + cents(b[key]), 0n);
    expect(sumOf('metal')).toBe(
      cents(snapshotValue(B).metalValue) - cents(snapshotValue(A).metalValue)
    );
    expect(sumOf('nonMetal')).toBe(
      cents(snapshotValue(B).nonMetalValue) - cents(snapshotValue(A).nonMetalValue)
    );
    // exact cents: 1,943,000 - 1,599,000
    expect(attribution.totalChange).toBe('344000.00');
    expect(sumBars(attribution.bars)).toBe('344000.00');
  });
});

describe('choosing the events of a waterfall', () => {
  const events: { id: string; event: SnapshotEvent }[] = [
    { id: 's1', event: 'contracting' },
    { id: 's2', event: 'goods_receipt' },
    { id: 's3', event: 'provisional_invoice' },
    { id: 's4', event: 'final_invoice' },
  ];

  it('AC1: defaults to Contracting as the start and the Final invoice as the end', () => {
    expect(defaultWaterfallChoice(events)).toEqual({ startId: 's1', endId: 's4' });
  });

  it('AC1: without a final invoice yet, the end is the newest event', () => {
    expect(defaultWaterfallChoice(events.slice(0, 3))).toEqual({ startId: 's1', endId: 's3' });
    expect(defaultWaterfallChoice(events.slice(0, 1))).toBeNull();
  });

  it('AC2: any event but the Final invoice can be the start, and the end must follow it', () => {
    expect(waterfallChoiceError(events, 's2', 's3')).toBeNull();
    expect(waterfallChoiceError(events, 's1', 's2')).toBeNull();
    expect(waterfallChoiceError(events, 's4', 's4')).toMatch(/final invoice/i);
    expect(waterfallChoiceError(events, 's3', 's2')).toMatch(/after the start/);
    expect(waterfallChoiceError(events, 's2', 's2')).toMatch(/after the start/);
    expect(waterfallChoiceError(events, 'nope', 's2')).toMatch(/start/);
    expect(waterfallChoiceError(events, 's1', 'nope')).toMatch(/end/);
  });
});
