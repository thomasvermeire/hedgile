import { describe, expect, it } from 'vitest';
import { clearUnusedQp, monthName, qpInputsFor, qpSentence } from './qp-sentence';

describe('the quotational period as a sentence', () => {
  it('D AC5: a fixed month names the month', () => {
    expect(qpSentence({ qpRule: 'fixed_month', qpMonth: '2019-04' })).toBe(
      'Average of April 2019 (fixed month)'
    );
    expect(qpSentence({ qpRule: 'fixed_month', qpMonth: '' })).toBe('Average of a fixed month');
    expect(monthName('2018-12')).toBe('December 2018');
    expect(monthName('soon')).toBe('soon');
  });

  it('D AC5: the first n business days follow the event month, or the delivery month without an event', () => {
    expect(
      qpSentence({
        qpRule: 'first_n_business_days',
        qpN: '10',
        qpOffset: '0',
        qpEvent: 'holding_title_certificate',
      })
    ).toBe(
      'Average of the first 10 business days of the month of the holding title certificate (M+0)'
    );
    expect(qpSentence({ qpRule: 'first_n_business_days', qpN: '4', qpOffset: '1' })).toBe(
      'Average of the first 4 business days of the month after the delivery month (M+1)'
    );
    expect(qpSentence({ qpRule: 'first_n_business_days', qpN: '', qpOffset: '' })).toBe(
      'Average of the first ? business days of the delivery month (M+0)'
    );
  });

  it('D AC5: a month average reads the month, a spot price is spot, no rule is empty', () => {
    expect(
      qpSentence({ qpRule: 'month_average', qpOffset: '1', qpEvent: 'holding_title_certificate' })
    ).toBe('Average of the month after the holding title certificate (M+1)');
    expect(qpSentence({ qpRule: 'month_average', qpOffset: '3', qpEvent: 'delivery' })).toBe(
      'Average of the month 3 months after the delivery (M+3)'
    );
    expect(qpSentence({ qpRule: 'month_average' })).toBe('Average of the delivery month (M+0)');
    expect(qpSentence({ qpRule: 'spot' })).toBe('Spot price');
    expect(qpSentence({ qpRule: '' })).toBe('');
  });

  it('D AC3: only the inputs of the chosen rule are needed, and the others are cleared', () => {
    expect(qpInputsFor('fixed_month')).toEqual({
      n: false,
      offset: false,
      event: false,
      month: true,
    });
    expect(qpInputsFor('first_n_business_days')).toEqual({
      n: true,
      offset: true,
      event: true,
      month: false,
    });
    // bug 6b1f1136: a month average can name its calendar month
    expect(qpInputsFor('month_average')).toEqual({
      n: false,
      offset: true,
      event: true,
      month: true,
    });
    expect(qpInputsFor('spot')).toEqual({ n: false, offset: false, event: false, month: false });
    expect(
      clearUnusedQp({
        qpRule: 'fixed_month',
        qpN: '10',
        qpOffset: '1',
        qpEvent: 'delivery',
        qpMonth: '2019-04',
      })
    ).toEqual({ qpRule: 'fixed_month', qpN: '', qpOffset: '', qpEvent: '', qpMonth: '2019-04' });
  });

  it('AC1 a month average of a stated month reads as that month (plus M+) and keeps the month on save', () => {
    expect(qpSentence({ qpRule: 'month_average', qpMonth: '2019-04' })).toBe(
      'Average of April 2019'
    );
    expect(qpSentence({ qpRule: 'month_average', qpMonth: '2019-03', qpOffset: '1' })).toBe(
      'Average of April 2019'
    );
    expect(
      clearUnusedQp({
        qpRule: 'month_average',
        qpN: '4',
        qpOffset: '',
        qpEvent: '',
        qpMonth: '2019-04',
      })
    ).toEqual({ qpRule: 'month_average', qpN: '', qpOffset: '', qpEvent: '', qpMonth: '2019-04' });
  });
});
