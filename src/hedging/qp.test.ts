import { describe, expect, it } from 'vitest';
import { QpParamsError, firstBusinessDays, resolveQp } from './qp';
import { WORKBOOK } from './fixtures/quote-table';

describe('QP rules', () => {
  it('AC1 final QPs: nickel M+1 of the 13/12/2018 event is January 2019, cobalt is the fixed month April 2019', () => {
    expect(resolveQp('month_average', { eventDate: WORKBOOK.deliveryDate, offset: 1 })).toEqual({
      type: 'avg',
      month: '2019-01',
      start: '2019-01-01',
      end: '2019-01-31',
    });
    expect(resolveQp('fixed_month', { month: '2019-04' })).toEqual({
      type: 'avg',
      month: '2019-04',
      start: '2019-04-01',
      end: '2019-04-30',
    });
  });

  it('AC1 M+1 rolls over the year end and handles a short February; M is the delivery month', () => {
    expect(resolveQp('month_average', { eventDate: '2018-12-31', offset: 1 }).start).toBe(
      '2019-01-01'
    );
    expect(resolveQp('month_average', { eventDate: '2019-01-15', offset: 1 }).end).toBe(
      '2019-02-28'
    );
    expect(resolveQp('month_average', { eventDate: '2019-01-15' }).month).toBe('2019-01');
    expect(resolveQp('month_average', { eventDate: '2018-11-30', offset: 3 }).month).toBe(
      '2019-02'
    );
    expect(resolveQp('fixed_month', { month: '2020-02' }).end).toBe('2020-02-29');
  });

  it('AC2 the provisional QP is the first ten business days of the Holding & Title month: 03-14/12/2018', () => {
    const qp = resolveQp('first_n_business_days', { eventDate: WORKBOOK.deliveryDate, n: 10 });
    expect(qp).toEqual({ type: 'avg', month: '2018-12', start: '2018-12-03', end: '2018-12-14' });
    expect(firstBusinessDays('2018-12')).toHaveLength(10);
    // A month that starts on a weekday starts on day 1; n and the offset move the window.
    expect(
      resolveQp('first_n_business_days', { eventDate: '2018-12-20', n: 10, offset: 1 })
    ).toMatchObject({
      start: '2019-01-01',
      end: '2019-01-14',
    });
    expect(resolveQp('first_n_business_days', { eventDate: '2018-12-20', n: 3 }).end).toBe(
      '2018-12-05'
    );
  });

  it('AC4 a spot QP is one day: start equals end', () => {
    expect(resolveQp('spot', { eventDate: '2019-01-05' })).toEqual({
      type: 'spot',
      month: '2019-01',
      start: '2019-01-05',
      end: '2019-01-05',
    });
  });

  it('AC1 a rule without its parameter is refused, and a bad date is refused', () => {
    expect(() => resolveQp('month_average', {})).toThrow(QpParamsError);
    expect(() => resolveQp('fixed_month', {})).toThrow(/needs a month/);
    expect(() => resolveQp('first_n_business_days', { eventDate: '2018-12-13' })).toThrow(
      /business days/
    );
    expect(() => resolveQp('spot', {})).toThrow(/event date/);
    expect(() => resolveQp('first_n_business_days', { eventDate: '2018-02-30', n: 10 })).toThrow();
    expect(() => resolveQp('fixed_month', { month: '2019-13' })).toThrow();
  });
});
