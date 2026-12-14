/**
 * Bug 6b1f1132 "Confirming a contract draft fails partway on the subrequest limit, leaving a contract half
 * saved": confirming the Glencore P118317 / 54917731 draft (one item, Ni + Co, 13 quality rows with H2O,
 * two charges, four pricing lines, spot) ran past the 50 subrequests of the free Workers plan after the
 * contract was written, so the draft, the PDF and the hedging lines were left in an unknown state.
 * These tests run the real confirm request and count every database call (`countingDb`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Statement } from '../db/client';
import { syncHedgingLines } from '../hedging/contract-sync.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable, tenantFor } from '../hedging/test-support';
import { explainCause } from '../notices/notices';
import { createApp } from '../server/app';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { countingDb, SUBREQUEST_BUDGET } from '../test/subrequests';
import { fixtureResponse } from './specimens';

const LIMIT = 'Error: Too many subrequests.';

const holdingTitle = { qpEvent: 'holding_title_certificate' };

/** The draft page's confirm form for the Glencore contract of the bug report. */
function glencoreConfirmBody(): Record<string, unknown> {
  const analysis = [
    ['H2O', '', '50', '46'],
    ['Ni', '38', '', '40'],
    ['Co', '2', '', '4'],
    ['Fe', '', '1', ''],
    ['Mg', '', '3', ''],
    ['Mn', '', '5', ''],
    ['Cu', '', '0.5', ''],
    ['Zn', '', '0.5', ''],
    ['Al', '', '1', ''],
    ['Si', '', '2', ''],
    ['Ca', '', '1', ''],
    ['Cr', '', '0.5', ''],
    ['S', '', '1', ''],
  ].map(([element, min, max, value]) => ({ element, min, max, value }));
  return {
    partnerId: 'bp_glencore',
    ourReference: 'P118317',
    externalNumber: '54917731',
    startDate: '2018-11-18',
    endDate: '2019-04-30',
    currency: 'USD',
    deliveryDate: '2018-12-15',
    expectedDeliveryMonth: '2018-12',
    contractType: 'spot',
    provisionalPct: '90',
    charges: [
      { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ],
    analysis,
    items: [
      {
        materialId: 'mat_m0001',
        quantity: '355',
        unit: 'mt',
        quantityBasis: 'contained_metal',
        quantityBasisElement: 'Ni',
        tolerancePct: '20',
        pricing: [
          {
            kind: 'provisional',
            metalReferenceId: NICKEL_REF,
            payablePct: '70',
            qpRule: 'first_n_business_days',
            qpN: 10,
            qpOffset: 0,
            ...holdingTitle,
          },
          {
            kind: 'final',
            metalReferenceId: NICKEL_REF,
            payablePct: '70',
            qpRule: 'month_average',
            qpOffset: 1,
            ...holdingTitle,
          },
          {
            kind: 'provisional',
            metalReferenceId: COBALT_REF,
            payablePct: '46',
            qpRule: 'first_n_business_days',
            qpN: 10,
            qpOffset: 0,
            ...holdingTitle,
          },
          {
            kind: 'final',
            metalReferenceId: COBALT_REF,
            payablePct: '46',
            qpRule: 'fixed_month',
            qpMonth: '2019-04',
          },
        ],
      },
    ],
  };
}

/** Wraps a database so the write of the first hedging line fails, wherever it is written. */
function failingAtHedgingLines(db: Db): Db {
  const touchesHedging = (text: string) => /INSERT INTO metal_hedging_lines/i.test(text);
  return {
    query: (text, params) => db.query(text, params),
    first: (text, params) => db.first(text, params),
    execute: (text, params) => {
      if (touchesHedging(text)) return Promise.reject(new Error('disk full'));
      return db.execute(text, params);
    },
    batch: (statements: readonly Statement[]) => {
      const at = statements.findIndex((s) => touchesHedging(s.text));
      if (at < 0) return db.batch(statements);
      // the failing statement runs inside the same transaction, right after the first hedging line
      return db.batch([
        ...statements.slice(0, at + 1),
        { text: 'SELECT 1 / 0', params: [] },
        ...statements.slice(at + 1),
      ]);
    },
  };
}

describe('confirming a contract draft (bug 6b1f1132)', () => {
  let db: TestDb;
  let counted: ReturnType<typeof countingDb>;
  let failing = false;
  const env = createTestEnv();
  const app = () => createApp({ db: () => (failing ? failingAtHedgingLines(db) : counted) });
  let cookie: string;

  beforeEach(async () => {
    db = await createTestDb();
    await hedgileWithQuoteTable(db);
    counted = countingDb(db);
    failing = false;
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
  });
  afterEach(async () => {
    await db.close();
  });

  async function draft(id = 'drf_glencore'): Promise<string> {
    await db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ($1, 'org_hedgile', 'u_hedge', 'purchase_contract', 'draft', $2, 'P118317.pdf', 'application/pdf', 1234, $3)`,
      [id, `drafts/${id}.pdf`, JSON.stringify(fixtureResponse('purchase_contract'))]
    );
    return id;
  }

  const confirm = async (draftId: string, body: unknown = glencoreConfirmBody()) => {
    counted.calls = 0;
    const res = await call(app(), env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie,
      body,
    });
    return { res, calls: counted.calls };
  };

  const count = async (table: string) =>
    (
      await db.first<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ${table} WHERE organisation_id = 'org_hedgile'`
      )
    )?.n ?? 0;

  const draftRow = (id: string) =>
    db.first<{ status: string; objectId: string | null }>(
      `SELECT status, object_id AS "objectId" FROM extraction_drafts WHERE id = $1`,
      [id]
    );

  const nothingSaved = async () => {
    for (const table of [
      'contracts',
      'contract_items',
      'contract_item_quality',
      'contract_charges',
      'contract_pricing_conditions',
      'pricing_lines',
      'metal_hedging_lines',
      'call_offs',
      'attachments',
    ]) {
      expect(await count(table), table).toBe(0);
    }
  };

  it('AC1 confirming the two-metal Glencore draft stays within the subrequest budget and saves everything', async () => {
    const draftId = await draft();
    const { res, calls } = await confirm(draftId);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    const { id } = (await res.json()) as { id: string };
    expect(await count('contracts')).toBe(1);
    expect(await count('contract_item_quality')).toBe(13);
    expect(await count('contract_charges')).toBe(2);
    expect(await count('pricing_lines')).toBe(4);
    expect(await count('call_offs')).toBe(1);
    // every pricing line is built: the finals have hedging lines, the provisionals their QP and quantity
    const lines = await db.query<{ metal: string; kind: string; built: boolean; hedged: number }>(
      `SELECT l.metal, l.kind, l.quantity_kg IS NOT NULL AS built,
              (SELECT COUNT(*)::int FROM metal_hedging_lines h WHERE h.pricing_line_id = l.id) AS hedged
         FROM pricing_lines l WHERE l.contract_id = $1 ORDER BY l.metal, l.kind`,
      [id]
    );
    expect(lines.map((l) => `${l.metal}:${l.kind}:${l.built}`)).toEqual([
      'Cobalt:final:true',
      'Cobalt:provisional:true',
      'Nickel:final:true',
      'Nickel:provisional:true',
    ]);
    expect(lines.filter((l) => l.kind === 'final').every((l) => l.hedged > 0)).toBe(true);
    expect(await draftRow(draftId)).toEqual({ status: 'confirmed', objectId: id });
    expect(
      await db.first(
        `SELECT 1 FROM attachments WHERE object_type = 'contract' AND object_id = $1 AND r2_key = $2`,
        [id, `drafts/${draftId}.pdf`]
      )
    ).not.toBeNull();
  });

  it('AC1 the hedging lines made in the confirm batch are the ones a later contract sync keeps as they are', async () => {
    const draftId = await draft();
    const { res } = await confirm(draftId);
    const { id } = (await res.json()) as { id: string };
    const snapshot = () =>
      db.query(
        `SELECT l.metal, l.kind, l.qp_start, l.qp_end, trim_scale(l.quantity_kg)::text AS kg, l.qp_estimated,
                l.backtrading, h.id AS hedging_id, h.quote_day, trim_scale(h.quantity_kg)::text AS hkg,
                h.price::text AS price, h.price_status
           FROM pricing_lines l LEFT JOIN metal_hedging_lines h ON h.pricing_line_id = l.id
          WHERE l.contract_id = $1 ORDER BY l.metal, l.kind, h.quote_day, h.id`,
        [id]
      );
    const before = await snapshot();
    const audits = await count('audit_log');
    // the sync every later save runs, reading the stored contract: nothing to change
    const result = await syncHedgingLines(tenantFor(db), id);
    expect(result.skipped).toEqual([]);
    expect(await snapshot()).toEqual(before);
    expect(await count('audit_log')).toBe(audits);
  });

  it('AC2 a step that fails midway leaves nothing saved and the draft open', async () => {
    const draftId = await draft();
    failing = true;
    const { res } = await confirm(draftId);
    expect(res.status).toBe(500);
    await nothingSaved();
    expect(await draftRow(draftId)).toEqual({ status: 'draft', objectId: null });
    // the draft can be confirmed afterwards
    failing = false;
    expect((await confirm(draftId)).res.status).toBe(201);
    expect(await count('contracts')).toBe(1);
  });

  it('AC3 confirming the same draft twice makes one contract: the second attempt answers with it', async () => {
    const draftId = await draft();
    const first = await confirm(draftId);
    expect(first.res.status).toBe(201);
    const { id } = (await first.res.json()) as { id: string };
    const again = await confirm(draftId);
    expect(again.res.status).toBe(200);
    expect(((await again.res.json()) as { id: string }).id).toBe(id);
    expect(await count('contracts')).toBe(1);
    expect(await count('attachments')).toBe(1);
  });

  it('AC3 a draft left half saved by the old confirm is linked to the contract already created, not confirmed into a second one', async () => {
    const draftId = await draft();
    const first = await confirm(draftId);
    const { id } = (await first.res.json()) as { id: string };
    // what the old confirm could leave behind: the contract written, the draft neither linked nor attached
    await db.execute(`DELETE FROM attachments WHERE object_id = $1`, [id]);
    await db.execute(
      `UPDATE extraction_drafts SET status = 'draft', object_id = NULL, confirmed_at = NULL WHERE id = $1`,
      [draftId]
    );
    const again = await confirm(draftId);
    expect(again.res.status).toBe(201);
    expect(((await again.res.json()) as { id: string }).id).toBe(id);
    expect(again.calls).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
    expect(await count('contracts')).toBe(1);
    expect(await draftRow(draftId)).toEqual({ status: 'confirmed', objectId: id });
    expect(await count('attachments')).toBe(1);
    // a draft half saved as 'confirmed' without its link is linked as well
    await db.execute(`DELETE FROM attachments WHERE object_id = $1`, [id]);
    await db.execute(`UPDATE extraction_drafts SET object_id = NULL WHERE id = $1`, [draftId]);
    const third = await confirm(draftId);
    expect([200, 201]).toContain(third.res.status);
    expect(((await third.res.json()) as { id: string }).id).toBe(id);
    expect(await count('contracts')).toBe(1);
    expect(await draftRow(draftId)).toEqual({ status: 'confirmed', objectId: id });
    expect(await count('attachments')).toBe(1);
  });

  it('AC4 hedging lines that cannot be made fail the confirm with a visible message, and nothing is saved', async () => {
    // Metal Bulletin cobalt publishes on Wednesdays and Fridays: none in April 2019, the Co final QP
    for (const day of ['03', '05', '10', '12', '17', '19', '24', '26']) {
      await db.execute(
        `INSERT INTO publication_holidays (id, organisation_id, calendar_id, date, name)
         VALUES ($1, 'org_hedgile', 'cal_mb_co', $2, 'Closed') ON CONFLICT DO NOTHING`,
        [`hol_test_${day}`, `2019-04-${day}`]
      );
    }
    const draftId = await draft();
    const { res } = await confirm(draftId);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: Record<string, string> };
    expect(body.error).toBe('invalid');
    const message = Object.values(body.issues).join(' ');
    expect(message).toMatch(/Cobalt final pricing line/);
    expect(message).toMatch(/publishes no price between 2019-04-01 and 2019-04-30/);
    expect(res.headers.get('X-Hedgile-Notices')).toBeNull();
    await nothingSaved();
    expect(await draftRow(draftId)).toEqual({ status: 'draft', objectId: null });
  });

  it('AC5 the subrequest-limit message does not tell the user to save again when part may be saved', async () => {
    const general = explainCause(LIMIT);
    expect(general).not.toMatch(/save again/i);
    expect(general).toMatch(/part of it may already be saved/i);
    // a draft confirm is all or nothing: it says so, and that the draft can be confirmed again
    const confirmCause = explainCause(LIMIT, { nothingSaved: true });
    expect(confirmCause).not.toMatch(/save again/i);
    expect(confirmCause).toMatch(/nothing was saved/i);
    expect(confirmCause).toMatch(/confirm it again/i);
  });

  it('AC5 a confirm that hits the subrequest limit answers that nothing was saved', async () => {
    const draftId = await draft();
    // the Worker refuses the call that writes (the limit is reached by then)
    const limited: Db = { ...db, batch: () => Promise.reject(new Error(LIMIT)) };
    limited.query = (t, p) => db.query(t, p);
    limited.first = (t, p) => db.first(t, p);
    limited.execute = (t, p) => db.execute(t, p);
    const limitedApp = createApp({ db: () => limited });
    const res = await call(limitedApp, env, 'POST', `/api/laimon/drafts/${draftId}/confirm`, {
      cookie,
      body: glencoreConfirmBody(),
    });
    expect(res.status).toBe(500);
    const { message } = (await res.json()) as { message: string };
    expect(message).toMatch(/nothing was saved/i);
    expect(message).not.toMatch(/save again/i);
    await nothingSaved();
    expect(await draftRow(draftId)).toEqual({ status: 'draft', objectId: null });
  });
});
