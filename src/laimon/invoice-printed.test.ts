import { describe, expect, it } from 'vitest';
import {
  addDays,
  declaredFromInvoice,
  dueDateOf,
  printedInvoiceOf,
  printedTotals,
  weightsInKg,
} from './invoice-printed';
import { fixtureResponse } from './specimens';

const fields = () => fixtureResponse('provisional_invoice');

describe('a provisional invoice draft as the invoice it becomes (story 6b1d7e71)', () => {
  it('AC1 reads every printed line and total of GLN-PI-2018-0412 exactly as printed', () => {
    const read = printedInvoiceOf(fields());
    expect(read.problems).toEqual({});
    expect(read.printed.weightLines).toHaveLength(2);
    expect(read.printed.containedMetals).toHaveLength(2);
    expect(read.printed.priceLines).toHaveLength(2);
    expect(read.printed.charges.map((c) => [c.code, c.amount, c.onFinal])).toEqual([
      ['SH', '-146149.76', false],
      ['TC', '-63940.52', false],
      ['DC', null, true],
    ]);
    expect([read.totalValue, read.provisionalPct, read.provisionalAmountDue]).toEqual([
      '2185755.86',
      '90',
      '1967180.27',
    ]);
    expect(weightsInKg(read.printed)).toEqual({ nwwKg: '1826872', ndwKg: '949973.44' });
    // the sums of the printed amounts (nothing recalculated): 2,395,846.14 - 210,090.28 = 2,185,755.86
    expect(printedTotals(read.printed)).toEqual({
      metalsTotal: '2395846.14',
      chargesTotal: '210090.28',
    });
  });

  it('AC1 names a printed field that cannot be stored', () => {
    const f = fields();
    f.dmt = { value: 'about 950', confidence: 0.5, evidence: null };
    expect(printedInvoiceOf(f).problems.dmt).toMatch(/not a number/);
  });

  it('AC2 the declared figures a delivery takes from the invoice: WMT, H2O %, assays, source provisional invoice', () => {
    expect(declaredFromInvoice(printedInvoiceOf(fields()).printed)).toEqual({
      declaredQuantity: '1826.87200',
      declaredUnit: 'mt',
      declaredSource: 'provisional_invoice',
      declaredH2oPct: '48.00',
      declaredAssays: [
        { element: 'Ni', percentage: '38.70' },
        { element: 'Co', percentage: '2.50' },
      ],
    });
  });

  it("AC4 the due date is the printed one; when it isn't printed, invoice date + paymentDaysProvisional", () => {
    expect(dueDateOf('2018-12-25', '2018-12-20', 30)).toEqual({
      dueDate: '2018-12-25',
      source: 'printed',
    });
    expect(dueDateOf(null, '2018-12-20', 5)).toEqual({
      dueDate: '2018-12-25',
      source: 'payment_days',
    });
    expect(dueDateOf('', '2018-12-20', null)).toEqual({ dueDate: null, source: null });
    // across a month and a year end
    expect(addDays('2018-12-20', 15)).toBe('2019-01-04');
    expect(addDays('2020-02-27', 2)).toBe('2020-02-29');
  });
});
