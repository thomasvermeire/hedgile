import { describe, expect, it } from 'vitest';
import {
  amountText,
  formatChargeMoneyLines,
  formatMetalLines,
  invoiceMoneyProblems,
  parseChargeMoneyLines,
  parseMetalLines,
  percentText,
} from './invoice-draft-money';
import { extractionKinds } from './kinds';
import { INVOICE_MONEY_RULES, serverExtractionKinds } from './kinds.server';

describe('invoice money lines', () => {
  it('AC1 both invoice kinds have the metal line field, the server kind schema too', () => {
    for (const id of ['provisional_invoice', 'final_invoice']) {
      expect(extractionKinds[id]!.fields.metalLines).toMatch(/payable amount/);
      expect(Object.keys(serverExtractionKinds[id]!.schema.shape)).toContain('metalLines');
    }
  });

  it('AC1 parses metal lines as decimal strings and names a malformed line', () => {
    const text =
      'Ni | $/MT | 8,015.00000 | 70.00% | 2,062,642.65\nCo | $/lb | 13.83458 | 46.00 | 333203.49';
    const { lines, unreadable } = parseMetalLines(text);
    expect(unreadable).toEqual([]);
    expect(lines[0]).toEqual({
      metal: 'Ni',
      priceUnit: '$/MT',
      unitPrice: '8015.00000',
      payablePct: '70.00',
      payableAmount: '2062642.65',
    });
    expect(formatMetalLines(lines)).toBe(
      'Ni | $/MT | 8015.00000 | 70.00 | 2062642.65\nCo | $/lb | 13.83458 | 46.00 | 333203.49'
    );
    expect(parseMetalLines('Ni | MT | 1 | 70 | 2').unreadable[0]).toMatch(
      /Metal line 1.*price unit/
    );
    expect(parseMetalLines('Ni | $/MT | 1 | 170 | 2').unreadable[0]).toMatch(/payable %/);
    expect(parseMetalLines('Ni | $/MT | 1 | 70').unreadable[0]).toMatch(/write "metal/);
  });

  it('AC2 a bracketed amount is stored negative, a leading minus is kept', () => {
    expect(amountText('(146,149.76)')).toBe('-146149.76');
    expect(amountText('-146,149.76')).toBe('-146149.76');
    expect(amountText('$ 2,062,642.65')).toBe('2062642.65');
    expect(amountText('(63,940.52)')).toBe('-63940.52');
    expect(amountText('1,000')).toBe('1000');
    expect(amountText('(-5)')).toBeNull();
    expect(amountText('abc')).toBeNull();
    expect(amountText('')).toBeNull();
    expect(percentText('90.00 %')).toBe('90.00');
    expect(percentText('101')).toBeNull();
  });

  it('AC2 parses charge lines, bracket amounts and the deferred flag; refuses bad lines', () => {
    const text = [
      'Shipping & Handling | $/WMT | 80.00000 | (146,149.76) |',
      'Treatment Charge | $/WMT | 35.00000 | -63,940.52 |',
      'Delivery costs | | | | final',
    ].join('\n');
    const { lines, unreadable } = parseChargeMoneyLines(text);
    expect(unreadable).toEqual([]);
    expect(lines.map((l) => [l.name, l.amount, l.onFinal])).toEqual([
      ['Shipping & Handling', '-146149.76', false],
      ['Treatment Charge', '-63940.52', false],
      ['Delivery costs', '', true],
    ]);
    expect(formatChargeMoneyLines(lines).split('\n')[2]).toBe('Delivery costs |  |  |  | final');
    expect(parseChargeMoneyLines('Delivery | | | 5 | final').unreadable[0]).toMatch(/no amount/);
    expect(parseChargeMoneyLines('Fee | $/WMT | 1 | |').unreadable[0]).toMatch(
      /Charge line 1.*amount/
    );
    expect(parseChargeMoneyLines('Fee | $/WMT | 1 | 2 | later').unreadable[0]).toMatch(/final/);
  });

  it('AC2 the reading rules tell Claude about brackets and the final flag', () => {
    expect(INVOICE_MONEY_RULES).toMatch(/brackets is negative/);
    expect(INVOICE_MONEY_RULES).toMatch(/final/);
    expect(serverExtractionKinds.provisional_invoice!.instructions).toContain(INVOICE_MONEY_RULES);
    expect(serverExtractionKinds.final_invoice!.instructions).toContain(INVOICE_MONEY_RULES);
  });

  it('AC3 has the totals fields and checks them', () => {
    for (const id of ['provisional_invoice', 'final_invoice']) {
      expect(Object.keys(extractionKinds[id]!.fields)).toEqual(
        expect.arrayContaining(['totalValue', 'provisionalPct', 'provisionalAmountDue'])
      );
    }
    const bad: Record<string, string> = { totalValue: 'lots', provisionalPct: '150' };
    const problems = invoiceMoneyProblems((n) => bad[n]).join('\n');
    expect(problems).toMatch(/totalValue/);
    expect(problems).toMatch(/provisionalPct/);
    expect(invoiceMoneyProblems(() => null)).toEqual([]);
  });
});
