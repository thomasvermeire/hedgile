import { describe, expect, it } from 'vitest';
import {
  buildClauses,
  emptyEssentials,
  groupThousands,
  mergeEssentials,
  missingFields,
  nextQuestion,
  refreshClauses,
  type Essentials,
} from './essentials';
import { S118360_ESSENTIALS } from './s118360.fixture';

const complete: Essentials = { ...S118360_ESSENTIALS, customerId: 'bp_1' };

describe('sales contract essentials', () => {
  it('AC1 (chat) an empty draft misses every required field, a complete one misses none', () => {
    expect(missingFields(emptyEssentials)).toEqual([
      'customer',
      'material',
      'quantity',
      'tolerance',
      'payable',
      'qp',
      'charges',
      'dates',
    ]);
    expect(missingFields(complete)).toEqual([]);
  });

  it('AC1 (chat) the question names only what is missing', () => {
    const partial: Essentials = { ...complete, tolerancePct: undefined, deliveryDate: undefined };
    const question = nextQuestion(missingFields(partial));
    expect(question).toContain('tolerance');
    expect(question).toContain('delivery date');
    for (const asked of ['customer', 'material', 'quantity', 'payable', 'charges']) {
      expect(question).not.toContain(asked);
    }
    expect(nextQuestion([])).toMatch(/everything I need/);
  });

  it('AC1 (chat) a metal in a QP rule without a payable % keeps payable missing, naming no other field', () => {
    const e: Essentials = { ...complete, payables: [{ metal: 'nickel', pct: '72' }] };
    expect(missingFields(e)).toEqual(['payable']);
  });

  it('a value Laimon did not read never overwrites one already captured; metals merge one by one', () => {
    const merged = mergeEssentials(complete, {
      material: undefined,
      tolerancePct: '10',
      payables: [{ metal: 'COBALT', pct: '55' }],
    });
    expect(merged.material).toBe(complete.material);
    expect(merged.tolerancePct).toBe('10');
    expect(merged.payables).toEqual([
      { metal: 'Nickel', pct: '72' },
      { metal: 'COBALT', pct: '55' },
    ]);
  });

  it('AC1 (template) the draft follows the template clause by clause with the S118360 figures', () => {
    const clauses = buildClauses(S118360_ESSENTIALS, {
      name: 'Traxys Far East Limited',
      number: 'C000001',
    });
    expect(clauses.map((c) => c.title)).toEqual([
      'Parties',
      'Material',
      'Quantity and tolerance',
      'Payable metal',
      'Price and quotational period',
      'Charges',
      'Delivery and title',
      'Currency',
    ]);
    const text = Object.fromEntries(clauses.map((c) => [c.id, c.text]));
    expect(text.parties).toContain('Traxys Far East Limited (customer C000001)');
    expect(text.material).toContain('Intermediate Product of Nickel Metallurgy');
    expect(text.quantity).toContain('657,407.4074 kg');
    expect(text.quantity).toContain('plus or minus 5%');
    expect(text.payable).toContain('Nickel 72%');
    expect(text.payable).toContain('Cobalt 50%');
    expect(text['quotational-period']).toContain('LME Daily Cash Settlement');
    expect(text['quotational-period']).toContain('Metal Bulletin Low Grade Low (MBLL)');
    expect(text.charges).toContain('shipping & handling 80');
    expect(text.charges).toContain('treatment 35');
    expect(text.delivery).toContain('2018-12-13');
    expect(clauses.every((c) => !c.edited && !c.text.includes('[to be completed]'))).toBe(true);
  });

  it('marks what is not known yet instead of inventing it', () => {
    const clauses = buildClauses(emptyEssentials);
    expect(clauses.every((c) => c.text.includes('[to be completed]'))).toBe(true);
  });

  it('AC2 (edit) refreshing the template keeps the wording the user edited', () => {
    const first = buildClauses(S118360_ESSENTIALS);
    const edited = first.map((c) =>
      c.id === 'delivery' ? { ...c, text: 'Delivered CIF Shanghai.', edited: true } : c
    );
    const refreshed = refreshClauses(
      edited,
      buildClauses({ ...S118360_ESSENTIALS, tolerancePct: '10' })
    );
    expect(refreshed.find((c) => c.id === 'delivery')?.text).toBe('Delivered CIF Shanghai.');
    expect(refreshed.find((c) => c.id === 'quantity')?.text).toContain('plus or minus 10%');
  });

  it('groups thousands in text without rounding', () => {
    expect(groupThousands('657407.4074')).toBe('657,407.4074');
    expect(groupThousands('1000')).toBe('1,000');
    expect(groupThousands('12')).toBe('12');
  });
});
