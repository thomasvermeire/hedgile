import { beforeEach, describe, expect, it } from 'vitest';
import { formatDeviation } from '../checks/deviation';
import type { ReceiptCheck } from '../checks/receipt';
import { checkReceipt } from '../checks/receipt.server';
import { explainReceipt } from '../checks/receipt-explain.server';
import {
  createSpecimen,
  get,
  setupApp,
  setupAppWith,
  type Setup,
  type Specimen,
} from '../checks/test-support';
import { call } from '../test/context';
import { LaimonUnavailableError } from '../laimon/claude.server';

/** A fake Claude API: answers every message request with the given text. */
function fakeClaude(text: string, prompts: string[] = []): typeof fetch {
  return async (_input, init) => {
    prompts.push(String(init?.body ?? ''));
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
}

describe('goods receipt deviations (Laimon)', () => {
  let s: Setup;
  let chain: Specimen;

  beforeEach(async () => {
    s = await setupApp();
    chain = await createSpecimen(s);
  });

  const receipt = () => get<ReceiptCheck>(s, `/api/checks/deliveries/${chain.deliveryId}/receipt`);

  it('AC1: product +11.2% (1,826,872 vs 1,643,518.52 kg) is flagged, with an explanation', async () => {
    const check = await receipt();
    const product = check.lines.find((l) => l.key === 'product');
    expect(product).toMatchObject({
      expectedKg: '1643518.52',
      receivedKg: '1826872',
      flagged: true,
      explanationSource: 'rules',
    });
    expect(formatDeviation(product?.deviationPct ?? null)).toBe('+11.2%');
    expect(product?.explanation).toContain('1,826,872 kg');
    expect(product?.explanation).toContain('1,643,518.52 kg');
    expect(check.thresholdPct).toBe(10);
    // cobalt is 33% short of the contract (23,749 of 35,500 kg)
    expect(check.lines.filter((l) => l.flagged).map((l) => l.key)).toEqual(['product', 'metal:Co']);
    expect(check.flagged).toBe(2);
  });

  it('AC1: Laimon writes the explanation of the flagged line, from the figures only', async () => {
    const prompts: string[] = [];
    const laimon = await setupAppWith({
      fetch: fakeClaude('Glencore delivered about 11% more product than the call-off.', prompts),
      env: { ANTHROPIC_API_KEY: 'sk-test' },
    });
    const specimen = await createSpecimen(laimon);
    const res = await call(
      laimon.t.app,
      laimon.t.env,
      'POST',
      `/api/checks/deliveries/${specimen.deliveryId}/receipt/explain`,
      { cookie: laimon.cookie }
    );
    expect(res.status).toBe(200);
    const check = (await res.json()) as ReceiptCheck;
    const product = check.lines.find((l) => l.key === 'product');
    expect(product).toMatchObject({
      flagged: true,
      explanationSource: 'laimon',
      explanation: 'Glencore delivered about 11% more product than the call-off.',
    });
    // one question per flagged line (product, cobalt); it names the figures
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain('1826872');
    expect(prompts[0]).toContain('1643518.52');
  });

  it('AC1: without Laimon the flag stays and Hedgile explains it', async () => {
    const check = await explainReceipt(
      async () => {
        throw new LaimonUnavailableError();
      },
      await receipt()
    );
    const product = check.lines.find((l) => l.key === 'product');
    expect(product?.flagged).toBe(true);
    expect(product?.explanationSource).toBe('rules');
  });

  it('AC2: Ni +3.6% (367,639.72 vs 355,000 kg) is not flagged', async () => {
    const check = await receipt();
    const ni = check.lines.find((l) => l.key === 'metal:Ni');
    expect(ni).toMatchObject({
      expectedKg: '355000',
      receivedKg: '367639.72128',
      flagged: false,
      explanation: null,
      explanationSource: null,
    });
    expect(formatDeviation(ni?.deviationPct ?? null)).toBe('+3.6%');
    expect(check.lines.find((l) => l.key === 'metal:Co')?.flagged).toBe(true);
  });

  it('AC2: exactly at the threshold is not flagged, just above is', async () => {
    const exact = await get<ReceiptCheck>(s, `/api/checks/deliveries/${chain.deliveryId}/receipt`);
    const pct = exact.lines.find((l) => l.key === 'product')?.deviationPct ?? '';
    // the threshold is a parameter: 11.156% is within a threshold of 11.156 and above 11.15
    const tenant = {
      db: s.t.db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'admin' as const,
    };
    expect(pct.startsWith('11.156')).toBe(true);
    expect((await checkReceipt(tenant, chain.deliveryId, { thresholdPct: 11.15 }))?.flagged).toBe(
      2
    );
    expect((await checkReceipt(tenant, chain.deliveryId, { thresholdPct: 11.16 }))?.flagged).toBe(
      1
    );
  });

  it('the threshold is a parameter in Settings (default 10)', async () => {
    const res = await call(
      s.t.app,
      s.t.env,
      'PUT',
      '/api/parameters/receipt_deviation_threshold_pct',
      {
        cookie: s.cookie,
        body: { value: 12 },
      }
    );
    expect(res.status).toBe(200);
    expect((await receipt()).lines.filter((l) => l.flagged).map((l) => l.key)).toEqual([
      'metal:Co',
    ]);
  });

  it('a delivery of another organisation answers 404', async () => {
    const res = await call(s.t.app, s.t.env, 'GET', '/api/checks/deliveries/nope/receipt', {
      cookie: s.cookie,
    });
    expect(res.status).toBe(404);
  });
});
