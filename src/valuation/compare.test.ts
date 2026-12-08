import { describe, expect, it } from 'vitest';
import { becameKnown, compareRuns, exposureDifference } from './compare';
import type { RunLine } from './lines';
import { buildMetalReport } from './report';

let n = 0;
function line(over: Partial<RunLine> = {}): RunLine {
  n += 1;
  return {
    id: `l${n}`,
    hedgingLineId: `h${n}`,
    pricingLineId: 'pl',
    contractId: 'con',
    contractNumber: 'PC000001',
    itemId: 'it',
    lotId: null,
    lotNumber: null,
    side: 'buy',
    lineKind: 'physical',
    metal: 'Nickel',
    referenceId: 'ref',
    quoteDay: '2019-01-02',
    deliveryDate: '2018-12-13',
    quantityKg: '1000',
    delivered: false,
    fixed: true,
    price: '10',
    closingPrice: '12',
    isReversal: false,
    storedStatus: 'KNOWN',
    ...over,
  };
}

const report = (lines: RunLine[], closingRate: string) =>
  buildMetalReport({
    metal: 'Nickel',
    closingRate,
    closingDate: '2019-05-03',
    method: 'WAVG',
    lines,
  });

describe('compare runs', () => {
  it('AC1 lists the lines that went from LAST KNOWN to KNOWN with the old and the new price', () => {
    const was = line({
      storedStatus: 'LAST_KNOWN',
      fixed: false,
      price: '12',
      quoteDay: '2019-01-15',
    });
    const now = { ...was, id: 'x', storedStatus: 'KNOWN' as const, fixed: true, price: '11.5' };
    expect(becameKnown([was], [now])).toEqual([
      expect.objectContaining({
        hedgingLineId: was.hedgingLineId,
        metal: 'Nickel',
        quoteDay: '2019-01-15',
        oldPrice: '12',
        newPrice: '11.5',
      }),
    ]);
  });

  it('AC1 leaves out lines that were KNOWN already, stay LAST KNOWN, or are in only one of the runs', () => {
    const known = line({ storedStatus: 'KNOWN' });
    const stays = line({ storedStatus: 'LAST_KNOWN' });
    const onlyBefore = line({ storedStatus: 'LAST_KNOWN' });
    const onlyAfter = line({ storedStatus: 'KNOWN' });
    expect(becameKnown([known, stays, onlyBefore], [known, stays, onlyAfter])).toEqual([]);
    expect(becameKnown([], [])).toEqual([]);
  });

  it('AC2 shows the exposure difference per metal, exact, second run minus first', () => {
    const a = line({ side: 'buy', quantityKg: '1000', price: '10', delivered: true });
    const b = line({ side: 'buy', quantityKg: '500', price: '10', delivered: true });
    const [metal] = exposureDifference([report([a], '12')], [report([a, b], '12')]);
    expect(metal?.metal).toBe('Nickel');
    const rows = metal?.rows ?? [];
    expect(rows.map((r) => r.key)).toEqual([
      'openCurrentFixed',
      'openPurchaseCommitments',
      'openSalesCommitments',
      'shortNet',
      'longNet',
    ]);
    for (const r of rows) {
      expect(Number(r.differenceKg)).toBeCloseTo(Number(r.toKg) - Number(r.fromKg), 5);
    }
    expect(rows.some((r) => Number(r.differenceKg) !== 0)).toBe(true);
  });

  it('AC2 a metal that only one run has counts as zero in the other', () => {
    const [metal] = exposureDifference([], [report([line({ delivered: true })], '12')]);
    const open = metal?.rows.find((r) => r.key === 'openCurrentFixed');
    expect(metal?.fromClosingRate).toBeNull();
    expect(open?.fromKg).toBe('0');
    expect(Number(open?.differenceKg)).toBe(Number(open?.toKg));
  });

  it('counts the lines only one run has', () => {
    const shared = line();
    const result = compareRuns({
      fromLines: [shared, line()],
      toLines: [shared, line()],
      fromReports: [],
      toReports: [],
    });
    expect(result).toMatchObject({ linesAdded: 1, linesRemoved: 1 });
  });
});
