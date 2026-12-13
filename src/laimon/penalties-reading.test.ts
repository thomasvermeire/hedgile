/**
 * The impurity penalty lines of a contract draft: reading the Aurelion specimen through the real
 * extractor (Claude faked), the line format, and the confirm form's body.
 */
import { describe, expect, it } from 'vitest';
import { claudeExtractor } from './claude.server';
import { confirmBody, formErrors } from './confirm-form';
import { contractDraftProblems, formatPenaltyLines, parsePenaltyLines } from './contract-draft';
import { serverExtractionKinds } from './kinds.server';
import {
  aurelionPenalties,
  aurelionResponse,
  aurelionSpecimen,
  compareToReference,
} from './specimens';

function fakeClaude(answer: unknown): typeof fetch {
  return async () =>
    new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify(answer) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
}

const pdf = new TextEncoder().encode('%PDF-1.7\nspecimen').buffer as ArrayBuffer;

describe('impurity penalty lines of a contract draft', () => {
  it('AC2 the Aurelion specimen is read with all 8 penalty rows: free limits, steps, rates and rejection limits', async () => {
    const extractor = claudeExtractor({
      config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
      fetch: fakeClaude(aurelionResponse()),
    });
    const { fields } = await extractor.extract(serverExtractionKinds.purchase_contract!, pdf);
    expect(compareToReference(fields, aurelionSpecimen.reference)).toEqual([]);
    const { lines, unreadable } = parsePenaltyLines(fields.penalties?.value);
    expect(unreadable).toEqual([]);
    expect(lines).toHaveLength(8);
    const row = (el: string) => lines.find((l) => l.elements === el)!;
    expect(lines.map((l) => l.elements)).toEqual([
      'As',
      'Sb',
      'Bi',
      'Pb+Zn',
      'Hg',
      'Cl',
      'F',
      'Cd',
    ]);
    expect(row('As')).toMatchObject({
      unit: 'pct',
      freeLimit: '0.20',
      step: '0.10',
      ratePerStep: '3.00',
      rejectionLimit: '0.50',
      currency: 'USD',
      rateBasis: 'dmt',
    });
    expect(row('Pb+Zn')).toMatchObject({
      freeLimit: '3.0',
      step: '1.0',
      ratePerStep: '1.50',
      rejectionLimit: '5.0',
    });
    expect(row('Hg')).toMatchObject({
      unit: 'ppm',
      freeLimit: '10',
      step: '1',
      ratePerStep: '0.25',
      rejectionLimit: '30',
    });
    expect(row('Cl')).toMatchObject({
      unit: 'ppm',
      freeLimit: '500',
      step: '100',
      ratePerStep: '1.00',
      rejectionLimit: '1000',
    });
    expect(row('F')).toMatchObject({
      unit: 'ppm',
      freeLimit: '300',
      step: '100',
      ratePerStep: '1.50',
      rejectionLimit: '600',
    });
    expect(row('Cd')).toMatchObject({
      unit: 'pct',
      freeLimit: '0.02',
      step: '0.01',
      ratePerStep: '1.00',
      rejectionLimit: '0.05',
    });
    expect(row('Sb')).toMatchObject({
      freeLimit: '0.05',
      step: '0.01',
      ratePerStep: '1.50',
      rejectionLimit: '0.10',
    });
    expect(row('Bi')).toMatchObject({
      freeLimit: '0.02',
      step: '0.01',
      ratePerStep: '2.00',
      rejectionLimit: '0.05',
    });
  });

  it('AC2 lines are written back unchanged and an element sum such as Pb+Zn is one row', () => {
    expect(formatPenaltyLines(parsePenaltyLines(aurelionPenalties).lines)).toBe(aurelionPenalties);
    expect(parsePenaltyLines('pb and zn | % | 3 | 1 | 1.5').lines[0]).toMatchObject({
      elements: 'Pb+Zn',
      currency: '',
      rateBasis: 'dmt',
      proRata: 'false',
    });
    expect(parsePenaltyLines('Hg | ppm | 1,000 | 1 | 1').lines[0]?.freeLimit).toBe('1000');
    const answer = aurelionResponse();
    answer.penalties = {
      value: aurelionPenalties.replace('| 0.20 |', '| 0.25 |'),
      confidence: 0.9,
      evidence: null,
    };
    expect(parsePenaltyLines(answer.penalties.value).lines[0]?.freeLimit).toBe('0.25');
  });

  it('AC2 unreadable lines are named: element, unit, step, rejection below the free limit, pro rata', () => {
    const bad = [
      'Arsenic1 | % | 0.2 | 0.1 | 3',
      'As | grams | 0.2 | 0.1 | 3',
      'As | % | 0.2 | 0 | 3',
      'As | % | 0.2 | 0.1 | 3 | USD | dmt | 0.1',
      'As | % | 0.2 | 0.1 | 3 | USD | dmt | 0.5 | maybe',
      'As | %',
    ].join('\n');
    const { lines, unreadable } = parsePenaltyLines(bad);
    expect(lines).toEqual([]);
    expect(unreadable).toHaveLength(6);
    expect(unreadable[0]).toMatch(/Penalty line 1.*not an element symbol/);
    expect(unreadable[1]).toMatch(/unit "grams"/);
    expect(unreadable[2]).toMatch(/step "0"/);
    expect(unreadable[3]).toMatch(/rejection limit "0.1"/);
    expect(unreadable[4]).toMatch(/pro rata "maybe"/);
    expect(contractDraftProblems((n) => (n === 'penalties' ? bad : null))).toHaveLength(6);
    // no penalty clause is not a problem
    expect(parsePenaltyLines(null)).toEqual({ lines: [], unreadable: [] });
  });

  it('AC1 the confirm form sends the penalty rows it has, and puts a server error on the row typed in', () => {
    const form = new FormData();
    const set = (n: number, values: Record<string, string>) =>
      Object.entries(values).forEach(([k, v]) => form.set(`penalty.${n}.${k}`, v));
    form.set('partnerId', 'bp_1');
    set(0, { elements: '', unit: 'pct', rateBasis: 'dmt', proRata: 'false' });
    set(1, {
      elements: 'As',
      unit: 'pct',
      freeLimit: '0.20',
      step: '0.10',
      ratePerStep: '3.00',
      rateBasis: 'dmt',
      proRata: 'true',
    });
    form.set('pricing.0.metalReferenceId', 'ref_1');
    form.set('pricing.0.metal', 'Nickel');
    form.set('pricing.0.payablePct', '70');
    form.set('pricing.0.qpRule', 'spot');
    const built = confirmBody('purchase_contract', form);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.body.penalties).toEqual([
        expect.objectContaining({ elements: 'As', freeLimit: '0.20', proRata: 'true' }),
      ]);
    }
    expect(formErrors('purchase_contract', form, { 'penalties.0.step': 'Too small' })).toEqual({
      'penalties.1.step': 'Too small',
    });
    // a form with no penalty rows sends none
    const plain = new FormData();
    plain.set('pricing.0.metalReferenceId', 'ref_1');
    plain.set('pricing.0.metal', 'Nickel');
    plain.set('pricing.0.payablePct', '70');
    plain.set('pricing.0.qpRule', 'spot');
    const without = confirmBody('purchase_contract', plain);
    expect(without.ok && 'penalties' in without.body).toBe(false);
  });
});
