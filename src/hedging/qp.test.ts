import { describe, expect, it } from 'vitest';
import { QpParamsError, firstBusinessDays, resolveQp } from './qp';
import { WORKBOOK } from './fixtures/quote-table';

describe('QP rules', () => {
  it('AC1 final QPs: nickel M+1 of the 13/12/2018 event is January 2019, cobalt is the fixed month April 2019', () => {
    expect(resolveQp('m_plus_1', { eventDate: WORKBOOK.deliveryDate })).toEqual({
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

  it('AC1 M+1 rolls over the year end and handles a short February', () => {
    expect(resolveQp('m_plus_1', { eventDate: '2018-12-31' }).start).toBe('2019-01-01');
    expect(resolveQp('m_plus_1', { eventDate: '2019-01-15' }).end).toBe('2019-02-28');
    expect(resolveQp('fixed_month', { month: '2020-02' }).end).toBe('2020-02-29');
  });

  it('AC2 the provisional QP is the first ten business days of the Holding & Title month: 03-14/12/2018', () => {
    const qp = resolveQp('first_ten_business_days', { eventDate: WORKBOOK.deliveryDate });
    expect(qp).toEqual({ type: 'avg', month: '2018-12', start: '2018-12-03', end: '2018-12-14' });
    expect(firstBusinessDays('2018-12')).toHaveLength(10);
    // A month that starts on a weekday starts on day 1.
    expect(resolveQp('first_ten_business_days', { eventDate: '2019-01-20' })).toMatchObject({
      start: '2019-01-01',
      end: '2019-01-14',
    });
  });

  it('AC4 a spot QP is one day: start equals end', () => {
    expect(resolveQp('spot', { spotDate: '2019-01-05' })).toEqual({
      type: 'spot',
      month: '2019-01',
      start: '2019-01-05',
      end: '2019-01-05',
    });
  });

  it('AC1 a rule without its parameter is refused, and a bad date is refused', () => {
    expect(() => resolveQp('m_plus_1', {})).toThrow(QpParamsError);
    expect(() => resolveQp('fixed_month', {})).toThrow(/needs a month/);
    expect(() => resolveQp('spot', {})).toThrow(/spot date/);
    expect(() => resolveQp('first_ten_business_days', { eventDate: '2018-02-30' })).toThrow();
    expect(() => resolveQp('fixed_month', { month: '2019-13' })).toThrow();
  });
});
