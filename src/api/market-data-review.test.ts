import { beforeEach, describe, expect, it } from 'vitest';
import type { PricePage } from '../prices/types';
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';

const LME = 'ref_lme_ni_cash';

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

async function setup(laimon: string | null, prompts: string[] = []) {
  const t = await testApp({
    now: () => new Date('2026-12-08T10:00:00Z'),
    ...(laimon === null
      ? {}
      : { fetch: fakeClaude(laimon, prompts), env: { ANTHROPIC_API_KEY: 'sk-test' } }),
  });
  await seedOrgWithUser(t.db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
  });
  await seedOrgWithUser(t.db, { orgId: 'org_b', orgName: 'B', userId: 'u2', email: 'b@x.test' });
  await t.db.execute(
    "DELETE FROM prices WHERE organisation_id = 'org_hedgile' AND metal_reference_id = $1 AND price_date >= '2018-12-31'",
    [LME]
  );
  await t.db.execute(
    `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
     VALUES ('prc_prev', 'org_hedgile', $1, '2018-12-31', 11.1, 'upload', '2026-12-01')`,
    [LME]
  );
  return {
    t,
    cookie: await signedInCookie(t.env, 'u1', 'org_hedgile'),
    other: await signedInCookie(t.env, 'u2', 'org_b'),
  };
}

const post = (t: TestApp, cookie: string, path: string, body?: unknown) =>
  call(t.app, t.env, 'POST', `/api/market-data${path}`, { cookie, ...(body ? { body } : {}) });

describe('/api/market-data price review', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  const prompts: string[] = [];

  describe('with Laimon', () => {
    beforeEach(async () => {
      prompts.length = 0;
      s = await setup('A 17% jump in two days: check the unit before you accept it.', prompts);
    });

    it('AC1: an outlier is flagged and comes back with Laimon explanation', async () => {
      const res = await post(s.t, s.cookie, `/metals/${LME}/prices`, {
        date: '2019-01-02',
        value: '13000.00',
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        id: string;
        flagged: boolean;
        explanation: { source: string; explanation: string };
      };
      expect(body.flagged).toBe(true);
      expect(body.explanation).toEqual({
        source: 'laimon',
        explanation: 'A 17% jump in two days: check the unit before you accept it.',
      });
      expect(prompts).toHaveLength(1);
      const page = (await (
        await call(s.t.app, s.t.env, 'GET', `/api/market-data/metals/${LME}/prices`, {
          cookie: s.cookie,
        })
      ).json()) as PricePage;
      expect(page.prices[0]?.review).toMatchObject({
        status: 'flagged',
        explanationSource: 'laimon',
      });
    });

    it('AC1: a price within the threshold is saved as before, without asking Laimon', async () => {
      const res = await post(s.t, s.cookie, `/metals/${LME}/prices`, {
        date: '2019-01-02',
        value: '11500.00',
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ flagged: false, explanation: null });
      expect(prompts).toHaveLength(0);
    });

    it('AC2: the flag is accepted through the API; a second accept is a 400', async () => {
      const { id } = (await (
        await post(s.t, s.cookie, `/metals/${LME}/prices`, {
          date: '2019-01-02',
          value: '13000.00',
        })
      ).json()) as { id: string };
      expect((await post(s.t, s.cookie, `/prices/${id}/accept`)).status).toBe(204);
      expect((await post(s.t, s.cookie, `/prices/${id}/accept`)).status).toBe(400);
      const page = (await (
        await call(s.t.app, s.t.env, 'GET', `/api/market-data/metals/${LME}/prices`, {
          cookie: s.cookie,
        })
      ).json()) as PricePage;
      expect(page.prices[0]?.review?.status).toBe('accepted');
    });

    it('AC2: the price is corrected through the API; a bad value is a 400 on value', async () => {
      const { id } = (await (
        await post(s.t, s.cookie, `/metals/${LME}/prices`, {
          date: '2019-01-02',
          value: '130000.00',
        })
      ).json()) as { id: string };
      const bad = await post(s.t, s.cookie, `/prices/${id}/correct`, { value: 'abc' });
      expect(bad.status).toBe(400);
      expect(await bad.json()).toHaveProperty('issues.value');
      expect(
        (await post(s.t, s.cookie, `/prices/${id}/correct`, { value: '11300.00' })).status
      ).toBe(204);
      const page = (await (
        await call(s.t.app, s.t.env, 'GET', `/api/market-data/metals/${LME}/prices`, {
          cookie: s.cookie,
        })
      ).json()) as PricePage;
      expect(page.prices[0]).toMatchObject({ value: '11300.00', review: { status: 'corrected' } });
    });

    it('AC1: asking Laimon again returns its explanation; another organisation gets 404 on every review route', async () => {
      const { id } = (await (
        await post(s.t, s.cookie, `/metals/${LME}/prices`, {
          date: '2019-01-02',
          value: '13000.00',
        })
      ).json()) as { id: string };
      const again = await post(s.t, s.cookie, `/prices/${id}/explain`);
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({ source: 'laimon' });
      for (const path of ['explain', 'accept']) {
        expect((await post(s.t, s.other, `/prices/${id}/${path}`)).status).toBe(404);
      }
      expect(
        (await post(s.t, s.other, `/prices/${id}/correct`, { value: '11300.00' })).status
      ).toBe(404);
    });
  });

  describe('without Laimon', () => {
    beforeEach(async () => {
      s = await setup(null);
    });

    it('AC1: the flag stands with the rule-based explanation', async () => {
      const res = await post(s.t, s.cookie, `/metals/${LME}/prices`, {
        date: '2019-01-02',
        value: '13000.00',
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        flagged: boolean;
        explanation: { source: string; explanation: string };
      };
      expect(body.flagged).toBe(true);
      expect(body.explanation.source).toBe('rules');
      expect(body.explanation.explanation).toContain('+17.1%');
    });
  });
});
