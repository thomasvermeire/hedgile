import { afterEach, describe, expect, it } from 'vitest';
import { createSampleChain, setupApp, type Setup } from '../contracts/test-support';
import { auditStatement } from '../db/audit';
import type { Tenant } from '../tenancy/tenant';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { TestDb } from '../test/db';
import { getHomeSummary } from './home.server';
import type { HomeSummary } from './home';

function tenantOf(db: TestDb, organisationId = 'org_hedgile'): Tenant {
  return {
    db,
    organisationId,
    organisationName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    userName: null,
    role: 'admin',
  };
}

/** An organisation with a user and nothing else (Hedgile itself comes with demo data from the migrations). */
async function emptyOrg(orgId = 'org_blank') {
  const t = await testApp();
  await seedOrgWithUser(t.db, {
    orgId,
    orgName: orgId,
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  return t;
}

const NOW = new Date('2019-02-10T10:00:00Z');
const openDrafts: TestDb[] = [];
afterEach(async () => {
  for (const db of openDrafts.splice(0)) await db.close();
});

async function demo(): Promise<{ s: Setup; tenant: Tenant }> {
  const s = await setupApp();
  openDrafts.push(s.t.db as TestDb);
  return { s, tenant: tenantOf(s.t.db as TestDb) };
}

describe('the home summary', () => {
  it('AC1 the setup checklist ticks a row only when the organisation has at least one, with its count and where to add it', async () => {
    const t = await emptyOrg();
    openDrafts.push(t.db as TestDb);
    const tenant = tenantOf(t.db as TestDb, 'org_blank');
    const empty = (await getHomeSummary(tenant, NOW)).setup;
    expect(empty.map((s) => s.label)).toEqual([
      'Companies',
      'Materials',
      'Customers',
      'Vendors',
      'First contract',
      'First document',
    ]);
    expect(empty.filter((s) => s.done)).toEqual([]);
    expect(empty.map((s) => s.to)).toEqual([
      '/master-data/companies/new',
      '/master-data/materials/new',
      '/master-data/customers/new',
      '/master-data/vendors/new',
      '/process/purchasing/contracts/new',
      '/laimon/documents/new',
    ]);

    await t.db.execute(
      "INSERT INTO companies (id, organisation_id, name) VALUES ('c1', 'org_blank', 'Acme')"
    );
    const one = (await getHomeSummary(tenant, NOW)).setup;
    expect(one.filter((s) => s.done).map((s) => s.key)).toEqual(['companies']);

    const { s, tenant: full } = await demo();
    await createSampleChain(s);
    const five = (await getHomeSummary(full, NOW)).setup;
    expect(five.filter((x) => !x.done).map((x) => x.key)).toEqual(['document']);
    await s.t.db.execute(
      "INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields) VALUES ('d1', 'org_hedgile', 'u1', 'contract', 'discarded', 'k', 'a.pdf', 'application/pdf', 1, '{}')"
    );
    expect((await getHomeSummary(full, NOW)).setup.every((x) => x.done)).toBe(true);
  });

  it('AC2 waiting for you counts document drafts, lots without an analysis and invoice drafts, and is all zero when nothing waits', async () => {
    const t = await emptyOrg();
    openDrafts.push(t.db as TestDb);
    const none = (await getHomeSummary(tenantOf(t.db as TestDb, 'org_blank'), NOW)).waiting;
    expect(none.map((w) => w.count)).toEqual([0, 0, 0]);
    expect(none.map((w) => w.to)).toEqual([
      '/laimon/documents/new',
      '/process/quality/analysis',
      '/process/purchasing/invoices',
    ]);

    const { s, tenant } = await demo();
    await createSampleChain(s);
    const insert = (id: string, kind: string, status: string) =>
      s.t.db.execute(
        `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
         VALUES ('${id}', 'org_hedgile', 'u1', '${kind}', '${status}', 'k', 'a.pdf', 'application/pdf', 1, '{}')`
      );
    await insert('d_contract', 'contract', 'draft');
    await insert('d_certificate', 'certificate', 'draft');
    await insert('d_invoice', 'invoice', 'draft');
    await insert('d_done', 'invoice', 'confirmed');
    await insert('d_gone', 'contract', 'discarded');
    await insert('d_unread', 'document', 'draft');
    const waiting = (await getHomeSummary(tenant, NOW)).waiting;
    expect(Object.fromEntries(waiting.map((w) => [w.key, w.count]))).toEqual({
      drafts: 2,
      lots: 1,
      invoices: 1,
    });
  });

  it('AC3 latest metal prices: one row per active reference, in its unit, with change, date and KNOWN status', async () => {
    const { s, tenant } = await demo();
    const db = s.t.db as TestDb;
    const price = (id: string, ref: string, date: string, value: string, review = 'none') =>
      db.execute(
        `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date, review_status)
         VALUES ('${id}', 'org_hedgile', '${ref}', '${date}', ${value}, 'manual', '2030-01-03', '${review}')`
      );
    await price('p1', 'ref_lme_ni_cash', '2030-01-02', '15.405');
    await price('p2', 'ref_lme_ni_cash', '2030-01-03', '15.32');
    // A flagged price is under review: it never counts as the latest.
    await price('p3', 'ref_lme_ni_cash', '2030-01-04', '99', 'flagged');
    await price('p4', 'ref_mb_co_mbll', '2030-01-02', '30.9');
    await price('p5', 'ref_mb_co_mbll', '2030-01-03', '31.0');
    const rows = (await getHomeSummary(tenant, new Date('2030-01-03T12:00:00Z'))).prices;
    expect(rows.map((r) => r.referenceId)).toEqual(['ref_mb_co_mbll', 'ref_lme_ni_cash']);
    const ni = rows.find((r) => r.referenceId === 'ref_lme_ni_cash');
    expect(ni).toMatchObject({
      value: '15320.00',
      unitLabel: 'USD/t',
      change: { direction: 'down', size: '85.00' },
      date: '2030-01-03',
      status: 'known',
      to: '/market-data/metals/ref_lme_ni_cash',
    });
    const co = rows.find((r) => r.referenceId === 'ref_mb_co_mbll');
    expect(co?.unitLabel).toBe('USD/lb');
    expect(co?.change?.direction).toBe('up');
    // The day after, the latest price is no longer published for that day: LAST KNOWN.
    const later = (await getHomeSummary(tenant, new Date('2030-01-04T12:00:00Z'))).prices;
    expect(later.every((r) => r.status === 'last_known')).toBe(true);
    // An inactive reference has no row.
    await db.execute("UPDATE metal_references SET active = FALSE WHERE id = 'ref_mb_co_mbll'");
    expect((await getHomeSummary(tenant, NOW)).prices.map((r) => r.referenceId)).toEqual([
      'ref_lme_ni_cash',
    ]);
    // A reference with no price has no row.
    await db.execute("DELETE FROM prices WHERE metal_reference_id = 'ref_lme_ni_cash'");
    expect((await getHomeSummary(tenant, NOW)).prices).toEqual([]);
  });

  it('AC4 hedging position: priced and unpriced tons per metal, and no entries without hedging lines', async () => {
    const t = await emptyOrg();
    openDrafts.push(t.db as TestDb);
    expect((await getHomeSummary(tenantOf(t.db as TestDb, 'org_blank'), NOW)).hedging).toEqual([]);

    const { s, tenant } = await demo();
    await createSampleChain(s);
    const open = (await getHomeSummary(tenant, NOW)).hedging;
    expect(open).toEqual([
      { metal: 'Cobalt', pricedMt: '0.00', unpricedMt: '86.40', pricedPct: 0 },
      { metal: 'Nickel', pricedMt: '0.00', unpricedMt: '1080.00', pricedPct: 0 },
    ]);
    // Fix every nickel line, and half of the cobalt kilograms.
    await s.t.db.execute(
      `UPDATE metal_hedging_lines SET price_status = 'KNOWN', price = 10, price_date = quote_day
        WHERE pricing_line_id IN (SELECT id FROM pricing_lines WHERE metal = 'Nickel')`
    );
    const fixed = (await getHomeSummary(tenant, NOW)).hedging;
    expect(fixed.find((h) => h.metal === 'Nickel')).toEqual({
      metal: 'Nickel',
      pricedMt: '1080.00',
      unpricedMt: '0.00',
      pricedPct: 100,
    });
    expect(fixed.find((h) => h.metal === 'Cobalt')?.pricedPct).toBe(0);
  });

  it('AC5 open contracts: counts of open purchase and sales contracts and the next two due', async () => {
    const t = await emptyOrg();
    openDrafts.push(t.db as TestDb);
    expect((await getHomeSummary(tenantOf(t.db as TestDb, 'org_blank'), NOW)).contracts).toEqual({
      purchase: 0,
      sales: 0,
      next: [],
    });

    const { s, tenant } = await demo();
    const chain = await createSampleChain(s);
    // A second call-off and delivery after the first, and one more call-off: only two are shown.
    await s.t.db.execute(
      `INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date, posting_date)
       VALUES ('co2', 'org_hedgile', '${chain.contractId}', '${chain.itemId}', 'PC000001/02', 10, 'mt', '2019-02-12', '2019-02-01'),
              ('co3', 'org_hedgile', '${chain.contractId}', '${chain.itemId}', 'PC000001/03', 10, 'mt', '2019-02-20', '2019-02-01')`
    );
    const open = (await getHomeSummary(tenant, NOW)).contracts;
    expect(open.purchase).toBe(1);
    expect(open.sales).toBe(0);
    expect(open.next.map((d) => [d.what, d.date])).toEqual([
      ['Call-off PC000001/02', '2019-02-12'],
      ['Call-off PC000001/03', '2019-02-20'],
    ]);
    expect(open.next[0]?.to).toBe('/process/purchasing/call-offs');
    // Dates in the past are not due.
    expect((await getHomeSummary(tenant, new Date('2019-04-01T00:00:00Z'))).contracts.next).toEqual(
      []
    );
    // A closed contract counts for nothing.
    await s.t.db.execute("UPDATE contracts SET status = 'closed'");
    expect(await getHomeSummary(tenant, NOW)).toMatchObject({
      contracts: { purchase: 0, sales: 0, next: [] },
    });
  });

  it('AC6 recent activity: the last 5 audit entries for an admin, newest first; a member gets none from the API', async () => {
    const t = await emptyOrg('org_hedgile');
    openDrafts.push(t.db as TestDb);
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u2',
      email: 'm@x.test',
      role: 'user',
    });
    for (let i = 1; i <= 7; i += 1) {
      const a = auditStatement({
        organisationId: 'org_hedgile',
        userId: 'u1',
        action: 'organisation.test_mode_changed',
        objectType: 'organisation',
        details: { testMode: i % 2 === 0, previousTestMode: i % 2 === 1, step: i },
      });
      await t.db.execute(a.text, a.params);
    }
    const admin = await signedInCookie(t.env, 'u1', 'org_hedgile');
    const member = await signedInCookie(t.env, 'u2', 'org_hedgile');
    const asAdmin = (await (
      await call(t.app, t.env, 'GET', '/api/session/home', { cookie: admin })
    ).json()) as HomeSummary;
    expect(asAdmin.activity).toHaveLength(5);
    expect(asAdmin.activity?.[0]).toMatchObject({ action: 'organisation.test_mode_changed' });
    const times = asAdmin.activity?.map((a) => a.id) ?? [];
    expect(new Set(times).size).toBe(5);

    const res = await call(t.app, t.env, 'GET', '/api/session/home', { cookie: member });
    expect(res.status).toBe(200);
    const text = await res.text();
    const asMember = JSON.parse(text) as HomeSummary;
    expect(asMember.activity).toBeNull();
    expect(text).not.toContain('test_mode_changed');
    expect(text).not.toContain('aud_');
  });

  it('AC7 at a glance: counts of companies, materials, customers and vendors', async () => {
    const t = await emptyOrg();
    openDrafts.push(t.db as TestDb);
    expect((await getHomeSummary(tenantOf(t.db as TestDb, 'org_blank'), NOW)).counts).toEqual({
      companies: 0,
      materials: 0,
      customers: 0,
      vendors: 0,
    });
    const { tenant } = await demo();
    expect((await getHomeSummary(tenant, NOW)).counts).toEqual({
      companies: 1,
      materials: 3,
      customers: 1,
      vendors: 1,
    });
  });
});
