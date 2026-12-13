import { describe, expect, it } from 'vitest';
import { claudeExtractor } from './claude.server';
import {
  formatContainedMetals,
  formatWeightLines,
  invoiceWeightProblems,
  parseContainedMetals,
  parseWeightLines,
} from './invoice-draft-weights';
import { extractionKinds } from './kinds';
import { serverExtractionKinds } from './kinds.server';
import { compareToReference, fixtureResponse, specimens } from './specimens';

const KINDS = ['provisional_invoice', 'final_invoice'];

describe('the weights block of an invoice draft', () => {
  it('AC1 both invoice kinds have repeatable weight lines plus total WMT, moisture % and DMT', () => {
    for (const id of KINDS) {
      const fields = extractionKinds[id]!.fields;
      for (const name of ['weightLines', 'totalWmt', 'moisturePct', 'dmt']) {
        expect(Object.keys(fields), `${id} ${name}`).toContain(name);
      }
      expect(Object.keys(serverExtractionKinds[id]!.schema.shape)).toContain('weightLines');
      expect(serverExtractionKinds[id]!.instructions).toMatch(
        /container type \| unit \| wet weight/
      );
    }
  });

  it('AC1 weight lines are read and written back unchanged, thousands separators dropped', () => {
    const text = 'HH containers | WMT | 0.00000\nQNVU/RNOU containers | WMT | 1826.87200';
    expect(formatWeightLines(parseWeightLines(text).lines)).toBe(text);
    expect(parseWeightLines('QNVU | WMT | 1,826.87200').lines).toEqual([
      { containerType: 'QNVU', unit: 'WMT', wetWeight: '1826.87200' },
    ]);
  });

  it('AC1 a malformed weight line is named; plain figures must be numbers', () => {
    expect(parseWeightLines('QNVU | WMT').unreadable[0]).toMatch(/Weight line 1.*write/);
    expect(parseWeightLines('A | WMT | 1\nQNVU | WMT | lots').unreadable[0]).toMatch(
      /Weight line 2.*"lots" is not a number/
    );
    expect(parseWeightLines('QNVU | 12 | 5').unreadable[0]).toMatch(/unit "12"/);
    expect(parseWeightLines(' | WMT | 5').unreadable[0]).toMatch(/container type is empty/);
    const p = invoiceWeightProblems((n) => ({ totalWmt: '1.8e3', dmt: '949.97344' })[n]);
    expect(p).toEqual(['totalWmt: "1.8e3" is not a number']);
  });

  it('AC2 contained metal lines keep element, grade, quantity and unit as printed', () => {
    const text = 'Ni | 38.70 | 367.63972 | MT\nCo | 2.50 | 52,358.32336 | lb';
    expect(parseContainedMetals(text).lines).toEqual([
      { element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' },
      { element: 'Co', gradePct: '2.50', quantity: '52358.32336', unit: 'lb' },
    ]);
    expect(formatContainedMetals(parseContainedMetals(text).lines)).toBe(
      'Ni | 38.70 | 367.63972 | MT\nCo | 2.50 | 52358.32336 | lb'
    );
  });

  it('AC2 a malformed contained metal line is named', () => {
    expect(parseContainedMetals('Ni | 38.70 | 367.6').unreadable[0]).toMatch(/line 1.*write/);
    expect(parseContainedMetals('nickel | 38.7 | 367 | MT').unreadable[0]).toMatch(/element/);
    expect(parseContainedMetals('Ni | high | 367 | MT').unreadable[0]).toMatch(/grade/);
    expect(parseContainedMetals('Ni | 38.7 | lots | MT').unreadable[0]).toMatch(/quantity/);
    expect(parseContainedMetals('Ni | 38.7 | 367 | 5').unreadable[0]).toMatch(/unit/);
  });

  it('AC3 reading GLN-PI-2018-0412 gives the weights and contained metals, each with evidence', async () => {
    const s = specimens.find((x) => x.id === 'GLN-PI-2018-0412 (PROVISIONAL INVOICE)')!;
    const kind = serverExtractionKinds[s.kindId]!;
    const extractor = claudeExtractor({
      config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
      fetch: async () =>
        new Response(
          JSON.stringify({
            id: 'm',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text: JSON.stringify(fixtureResponse(s.kindId)) }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        ),
    });
    const { fields } = await extractor.extract(
      kind,
      new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer
    );
    expect(compareToReference(fields, s.reference)).toEqual([]);
    // exact text, trailing zeros kept (compareToReference compares numbers by value)
    expect(fields.weightLines?.value).toBe(
      'HH containers | WMT | 0.00000\nQNVU/RNOU containers | WMT | 1826.87200'
    );
    expect(parseWeightLines(fields.weightLines?.value).lines).toHaveLength(2);
    expect(fields.totalWmt?.value).toBe('1826.87200');
    expect(fields.moisturePct?.value).toBe('48.00');
    expect(fields.dmt?.value).toBe('949.97344');
    expect(parseContainedMetals(fields.containedMetals?.value).lines).toEqual([
      { element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' },
      { element: 'Co', gradePct: '2.50', quantity: '52358.32336', unit: 'lb' },
    ]);
    for (const name of ['weightLines', 'totalWmt', 'moisturePct', 'dmt', 'containedMetals']) {
      expect(fields[name]?.evidence, name).toBeTruthy();
    }
    expect(fields.totalWmt?.evidence).toContain('1,826.87200 WMT');
    expect(invoiceWeightProblems((n) => fields[n]?.value)).toEqual([]);
  });
});
