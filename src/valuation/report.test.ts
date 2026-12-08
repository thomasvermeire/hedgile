import { describe, expect, it } from 'vitest';
import type { RunLine } from './lines';
import { buildMetalReport, REPORT_ROWS, type MetalReport } from './report';

let n = 0;
/** A hedging line as a run would have saved it. */
function line(over: Partial<RunLine> & Pick<RunLine, 'side' | 'quantityKg'>): RunLine {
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
    lineKind: 'physical',
    metal: 'Nickel',
    referenceId: 'ref',
    quoteDay: '2019-01-02',
    deliveryDate: '2018-12-13',
    delivered: true,
    fixed: true,
    price: '10',
    closingPrice: '12',
    isReversal: false,
    storedStatus: 'KNOWN',
    ...over,
  };
}

const report = (lines: RunLine[], closingRate = '12'): MetalReport =>
  buildMetalReport({
    metal: 'Nickel',
    closingRate,
    closingDate: '2019-05-03',
    method: 'WAVG',
    lines,
  });
const row = (r: MetalReport, key: string) => {
  const found = r.rows.find((x) => x.key === key);
  if (!found) throw new Error(`No row ${key}`);
  return found;
};

describe('Metal Report layout', () => {
  it('AC1 the rows follow the sheet: volume (kg metal), total value (USD) and unit price (USD/kg metal)', () => {
    // Column B of the sheet "Metal Report", top to bottom (spelling mistakes of the sheet corrected).
    const sheet = [
      'STARTING INVENTORY',
      'Strategic Inventory',
      'Current & Fixed',
      'Current & Not Yet Fixed',
      'PURCHASES',
      'Delivered & Fixed',
      'Delivered & Not Yet Fixed',
      'SALES',
      'Delivered & Fixed',
      'Delivered & Not Yet Fixed',
      'STRATEGIC INVENTORY',
      'Build-up',
      'Build-down',
      'ENDING INVENTORY',
      'Strategic Inventory',
      'Current & Fixed',
      'Current & Not Yet Fixed',
      'Check',
      'Purchase Commitments (Physical)',
      'Purchase Commitments (Paper)',
      'Purchase Commitments (Total)',
      'Sales Commitments (Physical)',
      'Sales Commitments (Paper)',
      'Sales Commitments (Total)',
      'COMMITMENTS BALANCE',
      'DF VS COMMITMENTS BALANCE',
      'OPEN CURRENT & FIXED',
      'OPEN PURCHASE COMMITMENTS',
      'OPEN SALES COMMITMENTS',
      'SHORT PHYSICAL',
      'LONG PHYSICAL',
      'SHORT PAPER',
      'LONG PAPER',
      'SHORT NET',
      'LONG NET',
    ];
    expect(REPORT_ROWS.map((r) => r.label)).toEqual(sheet);
    const r = report([line({ side: 'buy', quantityKg: '100' })]);
    expect(r.rows).toHaveLength(sheet.length);
    for (const x of r.rows) {
      expect(x.kg).toMatch(/^-?\d+\.\d{5}$/);
      if (x.valueUsd !== null) {
        expect(x.valueUsd).toMatch(/^-?\d+\.\d{2}$/);
        expect(x.unitPrice).toMatch(/^-?\d+\.\d{6}$/);
      }
    }
    // the rows that only have a volume in the sheet
    for (const key of [
      'ending.check',
      'shortPhysical',
      'longPhysical',
      'shortPaper',
      'longPaper',
      'shortNet',
      'longNet',
    ]) {
      expect(row(r, key).valueUsd).toBeNull();
      expect(row(r, key).unitPrice).toBeNull();
    }
    expect(r.closingRate).toBe('12.000000');
    expect(r.method).toBe('WAVG');
  });

  it('AC2 purchases, sales, ending inventory, commitments, open positions, short and long follow the sheet formulas', () => {
    const r = report([
      line({ side: 'buy', quantityKg: '1000', price: '10' }), // purchases delivered & fixed
      line({ side: 'buy', quantityKg: '500', price: '11' }),
      line({ side: 'sell', quantityKg: '400', price: '13' }), // sales delivered & fixed
      line({ side: 'buy', quantityKg: '200', fixed: false, price: '12' }), // delivered, not yet fixed: closing rate
      line({ side: 'sell', quantityKg: '50', fixed: false, price: '12' }),
      line({ side: 'buy', quantityKg: '300', delivered: false, price: '9' }), // purchase commitment
      line({ side: 'sell', quantityKg: '700', delivered: false, price: '14' }), // sales commitment
      line({ side: 'sell', quantityKg: '100', delivered: false, lineKind: 'paper', price: '15' }),
      line({ side: 'buy', quantityKg: '60', delivered: false, fixed: false, price: '12' }), // not yet delivered, not fixed: not reported
    ]);
    const v = (key: string) => {
      const x = row(r, key);
      return [x.kg, x.valueUsd, x.unitPrice];
    };
    expect(v('purchases.deliveredFixed')).toEqual(['1500.00000', '15500.00', '10.333333']);
    expect(v('purchases.deliveredNotFixed')).toEqual(['200.00000', '2400.00', '12.000000']);
    expect(v('purchases.total')).toEqual(['1700.00000', '17900.00', '10.529412']);
    expect(v('sales.deliveredFixed')).toEqual(['400.00000', '5200.00', '13.000000']);
    expect(v('sales.deliveredNotFixed')).toEqual(['50.00000', '600.00', '12.000000']);
    // ending inventory: WAVG of the delivered & fixed purchases on what is left, the closing rate on the rest
    expect(v('ending.currentFixed')).toEqual(['1100.00000', '11366.67', '10.333333']);
    expect(v('ending.currentNotFixed')).toEqual(['150.00000', '1800.00', '12.000000']);
    expect(v('ending.total')).toEqual(['1250.00000', '13166.67', '10.533333']);
    expect(row(r, 'ending.check').kg).toBe('0.00000');
    expect(v('purchaseCommitments.physical')).toEqual(['300.00000', '2700.00', '9.000000']);
    expect(v('purchaseCommitments.paper')).toEqual(['0.00000', '0.00', '0.000000']);
    expect(v('salesCommitments.physical')).toEqual(['700.00000', '9800.00', '14.000000']);
    expect(v('salesCommitments.paper')).toEqual(['100.00000', '1500.00', '15.000000']);
    expect(v('salesCommitments.total')).toEqual(['800.00000', '11300.00', '14.125000']);
    // commitments balance: the smaller side, at the difference of the prices
    expect(v('commitmentsBalance')).toEqual(['300.00000', '1537.50', '5.125000']);
    // stock (1100) against the 500 sales commitments left after the balance
    expect(v('dfVsCommitments')).toEqual(['500.00000', '1895.83', '3.791667']);
    expect(v('openCurrentFixed')).toEqual(['600.00000', '1000.00', '1.666667']);
    expect(v('openPurchaseCommitments')).toEqual(['0.00000', '0.00', '3.000000']);
    expect(v('openSalesCommitments')).toEqual(['0.00000', '0.00', '-2.125000']);
    expect(row(r, 'shortPhysical').kg).toBe('0.00000');
    expect(row(r, 'longPhysical').kg).toBe('700.00000');
    expect(row(r, 'shortPaper').kg).toBe('-100.00000');
    expect(row(r, 'longPaper').kg).toBe('0.00000');
    expect(row(r, 'shortNet').kg).toBe('0.00000');
    expect(row(r, 'longNet').kg).toBe('600.00000');
  });

  it('AC2 a short position: more delivered sales than purchases', () => {
    const r = report([
      line({ side: 'buy', quantityKg: '100', price: '10' }),
      line({ side: 'sell', quantityKg: '400', price: '13' }),
    ]);
    expect(row(r, 'ending.currentFixed')).toMatchObject({ kg: '-300.00000', valueUsd: '-3000.00' });
    expect(row(r, 'shortPhysical').kg).toBe('-300.00000');
    expect(row(r, 'longPhysical').kg).toBe('0.00000');
    expect(row(r, 'shortNet').kg).toBe('-300.00000');
    expect(row(r, 'longNet').kg).toBe('0.00000');
    expect(row(r, 'openCurrentFixed')).toMatchObject({ kg: '-300.00000', unitPrice: '2.000000' });
  });

  it('AC2 reversal lines net the lines they reverse, and the starting inventory and strategic movements are inputs', () => {
    const r = buildMetalReport({
      metal: 'Nickel',
      closingRate: '12',
      closingDate: '2019-05-03',
      method: 'WAVG',
      lines: [
        line({ side: 'buy', quantityKg: '100', price: '10' }),
        line({ side: 'buy', quantityKg: '-100', price: '10', isReversal: true }),
        line({ side: 'buy', quantityKg: '80', price: '10' }),
      ],
      inputs: {
        startCurrentFixed: { kg: '20', valueUsd: '180' },
        strategicBuildUp: { kg: '5', valueUsd: '60' },
      },
    });
    expect(row(r, 'purchases.deliveredFixed').kg).toBe('80.00000');
    // (180 + 800) / (20 + 80) x (20 + 80 - 5)
    expect(row(r, 'ending.currentFixed')).toMatchObject({ kg: '95.00000', valueUsd: '931.00' });
    expect(row(r, 'ending.strategic').kg).toBe('5.00000');
    expect(row(r, 'start.total').kg).toBe('20.00000');
    expect(row(r, 'ending.check').kg).toBe('0.00000');
  });

  it('AC2 the report keeps exact decimals: nothing is rounded before the figure is written out', () => {
    const r = report([
      line({ side: 'buy', quantityKg: '0.00001', price: '0.333333333333' }),
      line({ side: 'buy', quantityKg: '3', price: '0.333333333333' }),
    ]);
    expect(row(r, 'purchases.deliveredFixed')).toMatchObject({
      kg: '3.00001',
      valueUsd: '1.00',
      unitPrice: '0.333333',
    });
  });

  it('AC2 without lines every figure is zero and the not yet fixed rows show the closing rate', () => {
    const r = report([]);
    expect(row(r, 'purchases.total').kg).toBe('0.00000');
    expect(row(r, 'purchases.deliveredNotFixed').unitPrice).toBe('12.000000');
    expect(row(r, 'ending.currentNotFixed').unitPrice).toBe('12.000000');
    expect(row(r, 'openCurrentFixed').unitPrice).toBe('12.000000');
  });
});
