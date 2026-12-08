import { describe, expect, it } from 'vitest';
import { isBacktrading, lineRowClassName } from './backtrading';

describe('backtrading rule', () => {
  it('AC1 a QP that starts before the posting date is backtrading', () => {
    expect(isBacktrading('2019-01-01', '2019-01-15')).toBe(true);
    expect(isBacktrading('2018-12-03', '2018-12-20')).toBe(true);
  });

  it('AC1 a QP that starts on or after the posting date is not', () => {
    expect(isBacktrading('2019-01-01', '2019-01-01')).toBe(false);
    expect(isBacktrading('2019-04-01', '2018-11-18')).toBe(false);
  });

  it('AC2 backtrading rows get the light red row class, other rows do not', () => {
    expect(lineRowClassName({ backtrading: true })).toBe('row row--backtrading');
    expect(lineRowClassName({ backtrading: false })).toBe('row');
  });
});
