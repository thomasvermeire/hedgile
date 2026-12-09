/**
 * A fake Claude API that reads the Glencore specimen contract the way a model would with and without the
 * team's reading rules: it looks at the rules in the request's prompt and obeys the ones it finds, giving
 * each field the id of the rule that shaped it. No network.
 */
import { fixtureResponse } from '../laimon/specimens';

export interface FakeRequest {
  /** The text of the user turn, with the rules block if any. */
  prompt: string;
}

/** What a model reads without any rule: the printed number as ours, the months as written. */
function plainReading(): Record<string, unknown> {
  const fields = fixtureResponse('purchase_contract');
  return {
    ...fields,
    contractNumber: { value: '54917731', confidence: 0.8, evidence: 'Contract No. 54917731' },
    ourReference: { value: null, confidence: 0, evidence: null },
    theirReference: { value: null, confidence: 0, evidence: null },
    endDate: { value: 'April 2019', confidence: 0.7, evidence: 'valid until April 2019' },
    deliveryDate: { value: 'December 2018', confidence: 0.7, evidence: 'Delivery: December 2018' },
  };
}

/** The rules in the prompt as [id, instruction] (the format of `rulesPrompt`). */
export function rulesInPrompt(prompt: string): [string, string][] {
  return [...prompt.matchAll(/^- (rul_\w+)(?: \(only for [^)]*\))?: (.*)$/gm)].map(
    (m) => [m[1] ?? '', m[2] ?? ''] as [string, string]
  );
}

/** The reading a model gives for the prompt: plain, then each rule it finds applied. */
export function glencoreReading(prompt: string): Record<string, unknown> {
  const fields = plainReading();
  for (const [id, text] of rulesInPrompt(prompt)) {
    const t = text.toLowerCase();
    if (t.includes("buyer's reference")) {
      fields.ourReference = {
        value: 'P118317',
        confidence: 0.95,
        evidence: 'Buyer reference P118317',
        ruleId: id,
      };
      fields.theirReference = {
        value: '54917731',
        confidence: 0.95,
        evidence: 'Contract No. 54917731',
        ruleId: id,
      };
    }
    if (t.startsWith('end date') && t.includes('last day')) {
      fields.endDate = {
        value: '30/04/2019',
        confidence: 0.9,
        evidence: 'valid until April 2019',
        ruleId: id,
      };
    }
    if (t.startsWith('delivery date') && t.includes('15th')) {
      fields.deliveryDate = {
        value: '15/12/2018',
        confidence: 0.9,
        evidence: 'Delivery: December 2018',
        ruleId: id,
      };
    }
  }
  return fields;
}

/** The fetch the Anthropic SDK is given: answers each request with `glencoreReading` of its prompt. */
export function glencoreClaude(seen: FakeRequest[] = []): typeof fetch {
  return async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      messages?: { content?: { type: string; text?: string }[] }[];
    };
    const prompt = (body.messages?.[0]?.content ?? []).map((c) => c.text ?? '').join('\n');
    seen.push({ prompt });
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify(glencoreReading(prompt)) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
}
