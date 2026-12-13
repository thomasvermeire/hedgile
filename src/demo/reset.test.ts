import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleChain, setupApp, type Setup } from '../contracts/test-support';
import { tenantFor } from '../hedging/test-support';
import { call, seedOrgWithUser, signedInCookie } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { buildResetStatements } from './reset-plan';
import { DEMO_ORGANISATION_ID, resetRules } from './reset-rules';
import { resetDemoData } from './reset.server';
import { splitSql } from './sql';

const ORG = DEMO_ORGANISATION_ID;
const seedSql = readFileSync(join(process.cwd(), 'db/reset-demo.sql'), 'utf8');

/** Every base table of the schema that has an organisation_id column. */
async function organisationTables(db: TestDb): Promise<string[]> {
  const rows = await db.query<{ table_name: string }>(
    `SELECT c.table_name FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'organisation_id'
      ORDER BY c.table_name`
  );
  return rows.map((r) => r.table_name);
}

async function counts(db: TestDb, orgId: string): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of await organisationTables(db)) {
    result[table] =
      (
        await db.first<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM ${table} WHERE organisation_id = $1`,
          [orgId]
        )
      )?.n ?? 0;
  }
  return result;
}

/** Everything a rehearsal leaves behind, in Hedgile: a contract chain, files, drafts, runs, prices. */
async function rehearse(s: Setup): Promise<void> {
  const db = s.t.db as TestDb;
  await createSampleChain(s);
  await db.exec(`
    INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
      VALUES ('att_1', '${ORG}', 'contract', 'c', 'hedgile/att_1.pdf', 'a.pdf', 'application/pdf', 1, 'u1');
    INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
      VALUES ('dr_1', '${ORG}', 'u1', 'contract', 'draft', 'hedgile/dr_1.pdf', 'd.pdf', 'application/pdf', 1, '{}');
    INSERT INTO sales_drafts (id, organisation_id, user_id, posting_date) VALUES ('sd_1', '${ORG}', 'u1', '2026-12-08');
    INSERT INTO valuation_runs (id, organisation_id, number, run_date, valuation_method, posting_date)
      VALUES ('vr_1', '${ORG}', 'VR000001', '2019-02-01', 'WAVG', '2026-12-08');
    INSERT INTO valuation_run_metals (id, organisation_id, run_id, metal, closing_rate, closing_date)
      VALUES ('vrm_1', '${ORG}', 'vr_1', 'Nickel', 10, '2019-02-01');
    INSERT INTO strategic_builds (id, organisation_id, number, company_id, metal, total_kg, total_value, auditor_notice_acknowledged, posting_date)
      VALUES ('sb_1', '${ORG}', 'SB000001', 'co_hedgile_limited', 'Nickel', 1, 1, true, '2026-12-08');
    INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, attachment_id, posting_date)
      VALUES ('prc_2019', '${ORG}', 'ref_lme_ni_cash', '2019-02-01', 12, 'upload', 'att_1', '2026-12-08');
    INSERT INTO companies (id, organisation_id, name) VALUES ('c_extra', '${ORG}', 'Made during the demo');
    UPDATE organisations SET name = 'Renamed', base_currency = 'EUR', test_mode = true WHERE id = '${ORG}';
    UPDATE organisation_parameters SET value = '9' WHERE organisation_id = '${ORG}';
  `);
}

describe('demo reset', () => {
  let s: Setup;
  let db: TestDb;
  let admin: string;
  let member: string;
  let rivalAdmin: string;

  beforeEach(async () => {
    s = await setupApp();
    db = s.t.db as TestDb;
    admin = s.cookie;
    await seedOrgWithUser(db, {
      orgId: ORG,
      orgName: 'Hedgile',
      userId: 'u2',
      email: 'member@x.test',
      role: 'user',
    });
    member = await signedInCookie(s.t.env, 'u2', ORG);
    await seedOrgWithUser(db, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u9',
      email: 'rival@x.test',
      role: 'admin',
    });
    rivalAdmin = await signedInCookie(s.t.env, 'u9', 'org_rival');
  });

  const reset = (cookie: string) =>
    call(s.t.app, s.t.env, 'POST', '/api/settings/reset-demo', { cookie, body: {} });

  it('AC1: a member calling the reset API gets 403 and nothing is removed; an admin gets 200', async () => {
    await rehearse(s);
    const before = await counts(db, ORG);
    const res = await reset(member);
    expect(res.status).toBe(403);
    expect(await counts(db, ORG)).toEqual(before);
    expect((await reset(admin)).status).toBe(200);
    expect((await counts(db, ORG)).contracts).toBe(0);
  });

  it('AC1: signed-out callers get 401', async () => {
    expect((await call(s.t.app, s.t.env, 'POST', '/api/settings/reset-demo')).status).toBe(401);
  });

  it('AC4: every table with an organisation_id column has a reset rule (reading_rules is kept), and no rule is stale', async () => {
    const tables = await organisationTables(db);
    const ruled = resetRules.map((r) => r.table);
    expect(
      tables.filter((t) => !ruled.includes(t)),
      'tables without a rule in src/demo/reset-rules.ts'
    ).toEqual([]);
    expect(ruled.filter((t) => !tables.includes(t))).toEqual([]);
    expect(new Set(ruled).size).toBe(ruled.length);
    expect(
      resetRules
        .filter((r) => r.action === 'keep')
        .map((r) => r.table)
        .sort()
    ).toEqual(['audit_log', 'memberships', 'reading_rules']);
  });

  it('AC3: after a reset every ruled table holds only the seeded start data of the organisation', async () => {
    const fresh = await counts(db, ORG); // a fresh database after one reset: the start state
    await rehearse(s);
    expect((await counts(db, ORG)).contracts).toBeGreaterThan(0);
    await resetDemoData(
      tenantFor(db, ORG, 'u1'),
      { userId: 'u1', email: 'a@x.test' },
      createTestR2()
    );
    const after = await counts(db, ORG);
    for (const rule of resetRules) {
      if (rule.action === 'keep') continue;
      if (rule.seeded) expect(after[rule.table], rule.table).toBeGreaterThan(0);
      else expect(after[rule.table], rule.table).toBe(0);
      expect(after[rule.table], rule.table).toBe(fresh[rule.table]);
    }
    const org = await db.first<{ name: string; base_currency: string; test_mode: boolean }>(
      `SELECT name, base_currency, test_mode FROM organisations WHERE id = '${ORG}'`
    );
    expect(org).toEqual({ name: 'Hedgile', base_currency: 'USD', test_mode: false });
    expect(
      (
        await db.first<{ value: string }>(
          `SELECT value FROM organisation_parameters WHERE organisation_id = '${ORG}'`
        )
      )?.value
    ).toBe('5');
    expect((await counts(db, ORG)).memberships).toBe(2); // members kept
  });

  it('AC3: the reset runs again and again, and deletes the stored files of attachments and drafts', async () => {
    await rehearse(s);
    const bucket = createTestR2();
    await bucket.put('hedgile/att_1.pdf', new ArrayBuffer(1));
    await bucket.put('hedgile/dr_1.pdf', new ArrayBuffer(1));
    await bucket.put('rival/other.pdf', new ArrayBuffer(1));
    const tenant = tenantFor(db, ORG, 'u1');
    const first = await resetDemoData(tenant, { userId: 'u1', email: 'a@x.test' }, bucket);
    expect(first.removedFiles).toBe(2);
    expect(bucket.keys()).toEqual(['rival/other.pdf']);
    await resetDemoData(tenant, { userId: 'u1', email: 'a@x.test' }, bucket);
  });

  it('AC3: the reset is one atomic batch: a failing statement leaves the data as it was', async () => {
    await rehearse(s);
    const before = await counts(db, ORG);
    await expect(
      resetDemoData(
        tenantFor(db, ORG, 'u1'),
        { userId: 'u1', email: 'a@x.test' },
        createTestR2(),
        `${seedSql}\nINSERT INTO no_such_table VALUES (1);`
      )
    ).rejects.toThrow();
    expect(await counts(db, ORG)).toEqual(before);
  });

  it('AC3: the reset refuses an organisation other than the demo one', async () => {
    const res = await reset(rivalAdmin);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      issues: { resetDemo: 'Only the demo organisation can be reset' },
    });
    expect(() => buildResetStatements('org_rival', seedSql, { userId: null, email: null })).toThrow(
      /demo organisation/
    );
  });

  it('AC4: prices end at 31/12/2018 after a reset', async () => {
    await rehearse(s);
    const latest = async () =>
      (
        await db.first<{ d: string }>(
          `SELECT MAX(price_date) AS d FROM prices WHERE organisation_id = '${ORG}'`
        )
      )?.d;
    expect(await latest()).toBe('2019-02-01');
    expect((await reset(admin)).status).toBe(200);
    expect(await latest()).toBe('2018-12-31');
    expect(
      (
        await db.first<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM prices WHERE organisation_id = '${ORG}' AND price_date > '2018-12-31'`
        )
      )?.n
    ).toBe(0);
  });

  it('AC5: a reset in Hedgile changes nothing in another organisation', async () => {
    await db.exec(`
      INSERT INTO companies (id, organisation_id, name) VALUES ('c_rival', 'org_rival', 'Rival data');
      INSERT INTO materials (id, organisation_id, code, name, metal) VALUES ('m_rival', 'org_rival', 'R-1', 'Rival ore', 'Nickel');
      INSERT INTO business_partners (id, organisation_id, role, number, name) VALUES ('bp_rival', 'org_rival', 'vendor', 'V000001', 'Rival vendor');
      INSERT INTO metals (id, organisation_id, symbol, name) VALUES ('mtl_rival', 'org_rival', 'Ni', 'Nickel');
      INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, active)
        VALUES ('ref_rival', 'org_rival', 'Nickel', 'mtl_rival', 'Rival ref', 'LME', 'manual', true);
      INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
        VALUES ('prc_rival', 'org_rival', 'ref_rival', '2019-03-01', 15, 'manual', '2019-03-01');
      INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size)
        VALUES ('att_rival', 'org_rival', 'contract', 'x', 'rival/a.pdf', 'a.pdf', 'application/pdf', 1);
      INSERT INTO sales_drafts (id, organisation_id, user_id, posting_date) VALUES ('sd_rival', 'org_rival', 'u9', '2026-12-08');
      INSERT INTO organisation_parameters (organisation_id, key, value) VALUES ('org_rival', 'three_way_match_tolerance_pct', '7');
      UPDATE organisations SET test_mode = true WHERE id = 'org_rival';
    `);
    await rehearse(s);
    const snapshot = async () => {
      const out: Record<string, unknown> = { counts: await counts(db, 'org_rival') };
      for (const table of await organisationTables(db)) {
        out[table] = await db.query(
          `SELECT t::text AS row FROM ${table} t WHERE organisation_id = 'org_rival' ORDER BY 1`
        );
      }
      out['org'] = await db.first("SELECT * FROM organisations WHERE id = 'org_rival'");
      return out;
    };
    const before = await snapshot();
    expect((await counts(db, 'org_rival')).prices).toBe(1);
    expect((await reset(admin)).status).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it('AC6: each reset is recorded in the audit trail with who and when', async () => {
    const t0 = Date.now();
    await reset(admin);
    await reset(admin);
    const rows = await db.query<{
      user_id: string | null;
      object_type: string;
      object_id: string;
      details: { by: string; at: string };
      created_at: string;
    }>(
      `SELECT user_id, object_type, object_id, details, created_at FROM audit_log
        WHERE organisation_id = '${ORG}' AND action = 'demo.reset' AND user_id IS NOT NULL ORDER BY seq`
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.user_id).toBe('u1');
      expect(row.object_id).toBe(ORG);
      expect(row.details.by).toBe('a@x.test');
      expect(Date.parse(row.details.at)).toBeGreaterThanOrEqual(t0 - 1000);
      expect(row.created_at).toBeTruthy();
    }
    // The audit trail survives the reset, and the other organisation gets no entry.
    expect(
      (
        await db.first<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM audit_log WHERE organisation_id = 'org_rival' AND action = 'demo.reset'"
        )
      )?.n
    ).toBe(0);
  });

  it('db:reset and the button share one plan: the seed, the rule deletes and the audit row', async () => {
    await runSqlFile(db, 'db/reset-demo.sql');
    const statements = buildResetStatements(ORG, seedSql, { userId: null, email: null });
    expect(statements[0]?.text).toMatch(/^DELETE FROM sales_drafts WHERE organisation_id = \$1/);
    expect(statements.at(-1)?.text).toMatch(/INSERT INTO audit_log/);
    expect(statements.length).toBe(
      resetRules.filter((r) => r.action === 'reset').length + splitSql(seedSql).length + 1
    );
  });
});

describe('demo reset keeps reading rules', () => {
  let s: Setup;
  let db: TestDb;
  const run = () =>
    resetDemoData(tenantFor(db, ORG, 'u1'), { userId: 'u1', email: 'a@x.test' }, createTestR2());
  const rulesOf = (org: string) =>
    db.query(
      `SELECT r::text AS row FROM reading_rules r WHERE organisation_id = '${org}' ORDER BY id`
    );

  beforeEach(async () => {
    s = await setupApp();
    db = s.t.db as TestDb;
    await db.exec(`
      INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
        VALUES ('dr_rule', '${ORG}', 'u1', 'purchase_contract', 'draft', 'hedgile/r.pdf', 'r.pdf', 'application/pdf', 1, '{}');
      INSERT INTO reading_rules (id, organisation_id, kind, partner_id, instruction, example, active, created_by, source_draft_id, created_at)
        VALUES ('rul_all', '${ORG}', 'purchase_contract', NULL, 'Our number is the buyer reference', 'P118317', true, 'u1', 'dr_rule', '2026-12-01T10:00:00.000Z'),
               ('rul_gl', '${ORG}', 'purchase_contract', 'bp_glencore', 'Glencore QP rule', NULL, false, 'u1', NULL, '2026-12-02T10:00:00.000Z');
    `);
  });

  it('AC1: every reading rule is still there unchanged after a reset, only its source draft is cleared', async () => {
    const before = await db.query<{ id: string }>(
      `SELECT id, kind, instruction, example, partner_id, active, created_by, created_at, source_draft_id
         FROM reading_rules WHERE organisation_id = '${ORG}' ORDER BY id`
    );
    await run();
    const after = await db.query<Record<string, unknown>>(
      `SELECT id, kind, instruction, example, partner_id, active, created_by, created_at, source_draft_id
         FROM reading_rules WHERE organisation_id = '${ORG}' ORDER BY id`
    );
    expect(after).toHaveLength(2);
    expect(after).toEqual(before.map((r) => ({ ...r, source_draft_id: null })));
    expect(after.find((r) => r['id'] === 'rul_gl')?.['active']).toBe(false);
    await run(); // and again
    expect(
      await db.query(`SELECT id FROM reading_rules WHERE organisation_id = '${ORG}'`)
    ).toHaveLength(2);
  });

  it('AC2: a vendor-specific rule still points to its vendor, reseeded to the start values', async () => {
    await db.exec(
      `UPDATE business_partners SET name = 'Glencore renamed', city = 'Zug' WHERE id = 'bp_glencore'`
    );
    await run();
    const rule = await db.first<{ partner_id: string }>(
      `SELECT partner_id FROM reading_rules WHERE id = 'rul_gl'`
    );
    expect(rule?.partner_id).toBe('bp_glencore');
    const partner = await db.first<{ name: string; city: string }>(
      `SELECT name, city FROM business_partners WHERE id = 'bp_glencore'`
    );
    expect(partner).toEqual({ name: 'Glencore International AG', city: 'Baar' });
  });

  it('AC2: contracts of a kept vendor are deleted, and a partner the user created is kept while a rule points to it', async () => {
    await createSampleChain(s);
    await db.exec(`
      INSERT INTO business_partners (id, organisation_id, role, number, name) VALUES ('bp_mine', '${ORG}', 'vendor', 'V000009', 'My vendor');
      INSERT INTO business_partners (id, organisation_id, role, number, name) VALUES ('bp_unused', '${ORG}', 'vendor', 'V000010', 'Unused vendor');
      UPDATE reading_rules SET partner_id = 'bp_mine' WHERE id = 'rul_all';
    `);
    await run();
    expect((await counts(db, ORG)).contracts).toBe(0);
    const ids = (
      await db.query<{ id: string }>(
        `SELECT id FROM business_partners WHERE organisation_id = '${ORG}' ORDER BY id`
      )
    ).map((r) => r.id);
    expect(ids).toContain('bp_mine');
    expect(ids).not.toContain('bp_unused');
    expect(ids).toContain('bp_glencore');
  });

  it('AC5: reading rules of another organisation are untouched', async () => {
    await seedOrgWithUser(db, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u9',
      email: 'rival@x.test',
      role: 'admin',
    });
    await db.exec(`
      INSERT INTO business_partners (id, organisation_id, role, number, name) VALUES ('bp_rival', 'org_rival', 'vendor', 'V000001', 'Rival vendor');
      INSERT INTO reading_rules (id, organisation_id, kind, partner_id, instruction, created_by)
        VALUES ('rul_rival', 'org_rival', 'invoice', 'bp_rival', 'Rival rule', 'u9');
    `);
    const before = await rulesOf('org_rival');
    expect(before).toHaveLength(1);
    await run();
    expect(await rulesOf('org_rival')).toEqual(before);
    expect(await db.first(`SELECT id FROM business_partners WHERE id = 'bp_rival'`)).toBeTruthy();
  });
});

describe('splitSql', () => {
  it('splits at statement ends, not at semicolons in strings or comments', () => {
    expect(
      splitSql("-- note; here\nINSERT INTO a VALUES ('x;y', 'it''s');\n\nDELETE FROM a; -- end;\n")
    ).toEqual(["INSERT INTO a VALUES ('x;y', 'it''s')", 'DELETE FROM a']);
  });
});
