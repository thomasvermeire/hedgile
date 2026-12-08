import { describe, expect, it } from 'vitest';
import {
  PriceFileError,
  buildPriceFile,
  headerName,
  parseFileDate,
  parseFilePrice,
  parsePriceFile,
} from './price-file';

describe('price file layout', () => {
  const columns = [
    { name: 'LME Nickel Cash Settlement', unit: 'mt' as const },
    { name: 'Metal Bulletin Low Grade Low (MBLL)', unit: 'lb' as const },
  ];

  it('AC1: writes a Date column and one column per reference, oldest date first, empty where no price', () => {
    const rows = new Map([
      ['2019-01-04', ['11600.00', '14.2000']],
      ['2019-01-02', ['11500.50', '']],
    ]);
    expect(buildPriceFile(columns, rows)).toBe(
      [
        'Date,LME Nickel Cash Settlement (USD/t),Metal Bulletin Low Grade Low (MBLL) (USD/lb)',
        '2019-01-02,11500.50,',
        '2019-01-04,11600.00,14.2000',
        '',
      ].join('\r\n')
    );
  });

  it('AC1: reads back what it wrote', () => {
    const text = buildPriceFile(columns, new Map([['2019-01-02', ['11500.50', '14.1250']]]));
    expect(parsePriceFile(text)).toEqual({
      headers: [
        'LME Nickel Cash Settlement (USD/t)',
        'Metal Bulletin Low Grade Low (MBLL) (USD/lb)',
      ],
      rows: [{ line: 2, date: '2019-01-02', cells: ['11500.50', '14.1250'] }],
    });
  });

  it('AC1: reads semicolon and tab separated files, a byte order mark and quoted cells', () => {
    expect(parsePriceFile('\uFEFFDate;A;B\n2019-01-02;"1,5";2\n').rows[0]?.cells).toEqual([
      '1,5',
      '2',
    ]);
    expect(parsePriceFile('Date\tA\n2019-01-02\t3\n').rows[0]?.cells).toEqual(['3']);
    expect(parsePriceFile('Date,"A, with comma"\n2019-01-02,3\n').headers).toEqual([
      'A, with comma',
    ]);
  });

  it('AC1: refuses a file that is not a price file', () => {
    expect(() => parsePriceFile('')).toThrow(PriceFileError);
    expect(() => parsePriceFile('Day,A\n2019-01-02,3')).toThrow('headed Date');
    expect(() => parsePriceFile('Date\n2019-01-02')).toThrow('no reference columns');
    expect(() => parsePriceFile('Date,"A\n2019-01-02,3')).toThrow('never closed');
  });

  it('AC1: dates as 2019-01-02 or day first 02/01/2019; prices with thousands separators', () => {
    expect(parseFileDate('2019-01-02')).toBe('2019-01-02');
    expect(parseFileDate('02/01/2019')).toBe('2019-01-02');
    expect(parseFileDate('2/1/2019')).toBe('2019-01-02');
    expect(parseFileDate('31/02/2019')).toBeNull();
    expect(parseFileDate('January')).toBeNull();
    expect(parseFilePrice('11454.55')).toBe('11454.55');
    expect(parseFilePrice('11,454.55')).toBe('11454.55');
    expect(parseFilePrice(' 11 454.55 ')).toBe('11454.55');
    expect(parseFilePrice('11,45')).toBeNull();
    expect(parseFilePrice('abc')).toBeNull();
    expect(parseFilePrice('-3')).toBeNull();
  });

  it('AC1: a header is a reference name with an optional unit', () => {
    expect(headerName('LME Nickel Cash Settlement (USD/t)')).toEqual({
      name: 'LME Nickel Cash Settlement',
      unit: 'usd/t',
    });
    expect(headerName('Metal Bulletin Low Grade Low (MBLL)')).toEqual({
      name: 'Metal Bulletin Low Grade Low (MBLL)',
      unit: null,
    });
  });
});
