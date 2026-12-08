/**
 * Extraction on the five hackathon specimens. Claude is faked (no network): the model's answer for
 * each specimen goes through the real extractor (prompt, schema, normalisation) and the result is
 * compared with the reference figures. `pnpm test` runs this in CI, so a wrong figure fails the run.
 */
import { describe, expect, it } from 'vitest';
import { claudeExtractor } from './claude.server';
import { extractionKinds } from './kinds';
import { serverExtractionKinds } from './kinds.server';
import { compareToReference, fixtureResponse, specimens } from './specimens';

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

async function extractSpecimen(kindId: string, answer: unknown = fixtureResponse(kindId)) {
  const kind = serverExtractionKinds[kindId];
  if (!kind) throw new Error(`unknown kind ${kindId}`);
  const extractor = claudeExtractor({
    config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
    fetch: fakeClaude(answer),
  });
  return (await extractor.extract(kind, pdf)).fields;
}

const spec = (id: string) => {
  const s = specimens.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('extraction on the hackathon specimens', () => {
  it('every specimen has a server kind with the same fields as its browser kind', () => {
    for (const s of specimens) {
      expect(Object.keys(serverExtractionKinds[s.kindId]!.schema.shape).sort()).toEqual(
        Object.keys(extractionKinds[s.kindId]!.fields).sort()
      );
    }
  });

  it('AC1 Contract P118317: the contract fields are read, and the vendor is the one in master data', async () => {
    const s = spec('Contract P118317');
    const fields = await extractSpecimen(s.kindId);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    // every field of the kind is present in the draft, empty ones as null with confidence 0
    expect(Object.keys(fields).sort()).toEqual(
      Object.keys(extractionKinds[s.kindId]!.fields).sort()
    );
    expect(fields.buyer).toEqual({ value: null, confidence: 0, evidence: null });
  });

  it('AC2 GLN-PI-2018-0412: total 2,185,755.86 and 90% due 1,967,180.27 USD', async () => {
    const s = spec('GLN-PI-2018-0412');
    const fields = await extractSpecimen(s.kindId);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    expect(fields.totalAmount?.value).toBe('2,185,755.86');
    expect(fields.amountDue?.value).toBe('1,967,180.27');
    expect(fields.currency?.value).toBe('USD');
    // the figures agree with each other: 90% of the total, to the cent
    expect(Math.round((218575586 * 90) / 100)).toBe(196718027);
  });

  it('AC3 CoI MM/52651: 20 lots over 2 B/L; 1,822,932 kg NWW, 48.06% H2O, 946,808.9 kg NDW', async () => {
    const s = spec('CoI MM/52651');
    const fields = await extractSpecimen(s.kindId);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    expect(fields.lotCount?.value).toBe('20');
    expect(fields.billsOfLading?.value).toBe('2');
    // dry weight follows from wet weight and moisture within the rounding of the moisture figure
    const ndw = 1822932 * (1 - 0.4806);
    expect(Math.abs(ndw - 946808.9) / 946808.9).toBeLessThan(0.0001);
  });

  it('AC4 CoA GLN-COA-2019-0052: per-lot Ni, Co and impurities; Ni 38.26%, Co 2.39%', async () => {
    const s = spec('CoA GLN-COA-2019-0052');
    const fields = await extractSpecimen(s.kindId);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    const lots = (fields.lots?.value ?? '').split('\n');
    expect(lots).toHaveLength(20);
    for (const line of lots) {
      expect(line).toMatch(/Ni \d+\.\d+%/);
      expect(line).toMatch(/Co \d+\.\d+%/);
      expect(line).toMatch(/(Fe|Cu|Zn) \d/);
    }
  });

  it('AC5 GLN-FI-2019-0187: 11,454.54545 USD/t, 15.11435 USD/lb, total 3,084,961.91, due 1,117,781.64 USD', async () => {
    const s = spec('GLN-FI-2019-0187');
    const fields = await extractSpecimen(s.kindId);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    // due = final total minus the 90% already paid on the proforma
    expect(308496191 - 196718027).toBe(111778164);
  });

  it('AC6 a wrong figure on any specimen is reported and fails the comparison', async () => {
    for (const s of specimens) {
      const answer = fixtureResponse(s.kindId);
      const field = Object.keys(s.reference).find((k) => /\d/.test(s.reference[k]!))!;
      answer[field] = { value: '1.00', confidence: 0.9, evidence: '1.00' };
      const wrong = compareToReference(await extractSpecimen(s.kindId, answer), s.reference);
      expect(wrong.length, s.id).toBeGreaterThan(0);
      expect(wrong[0]).toContain(field);
    }
  });

  it('AC6 numbers compare by value, text by exact match, and a missing figure is wrong', () => {
    const fields = {
      a: { value: '1,967,180.270', confidence: 1, evidence: null },
      b: { value: 'usd', confidence: 1, evidence: null },
      c: { value: null, confidence: 0, evidence: null },
    };
    expect(compareToReference(fields, { a: '1,967,180.27' })).toEqual([]);
    expect(compareToReference(fields, { b: 'USD' })).toHaveLength(1);
    expect(compareToReference(fields, { c: '5' })).toHaveLength(1);
  });
});
