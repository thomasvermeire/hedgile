import { beforeEach, describe, expect, it } from 'vitest';
import { addAnalysis, createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { call } from '../../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';
import { readTools } from './index';

interface Item {
  id: string;
  url: string;
  [key: string]: unknown;
}
interface PageOf<T = Item> {
  items: T[];
  nextCursor: string | null;
  total: number;
}

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let token: string;
let specimen: Awaited<ReturnType<typeof createSpecimen>>;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute('UPDATE users SET issuer = $1', [provider.issuer]);
  h = harnessOn(s.t, provider);
  token = await h.token('u1');
  specimen = await createSpecimen(s);
  await s.t.db.execute("UPDATE contracts SET external_number = 'P118317' WHERE id = $1", [
    specimen.contractId,
  ]);
});

describe('Claude read tools: process objects', () => {
  it('AC1: "Which purchase contracts are open?" returns P118317 with a url that opens it', async () => {
    const { data, isError } = await h.callTool<PageOf>(token, 'list_contracts', {
      side: 'purchase',
      open: true,
    });
    expect(isError).toBe(false);
    const found = data.items.find((c) => c.externalNumber === 'P118317');
    expect(found).toMatchObject({ number: 'PC000001', direction: 'purchase', status: 'open' });
    expect(found?.url).toBe(`http://localhost/process/purchasing/contracts/${specimen.contractId}`);
    // the address is one the router has: process/:side/contracts/:contractId
    expect(new URL(found!.url).pathname).toMatch(
      /^\/process\/(purchasing|sales)\/contracts\/[^/]+$/
    );
    expect(found?.materials).toEqual([
      expect.objectContaining({ code: 'M-0001', name: expect.any(String) }),
    ]);
    // the person can open it: the page's own API answers for that contract
    const page = await call(s.t.app, s.t.env, 'GET', `/api/contracts/${specimen.contractId}`, {
      cookie: s.cookie,
    });
    expect(page.status).toBe(200);
  });

  it('AC1: filters by side, number, partner and material, and pages the list', async () => {
    const ask = async (args: Record<string, unknown>) =>
      (await h.callTool<PageOf>(token, 'list_contracts', args)).data;
    expect((await ask({ side: 'sales' })).items).toHaveLength(0);
    expect((await ask({ open: false })).items).toHaveLength(0);
    expect((await ask({ number: 'p1183' })).items).toHaveLength(1);
    expect((await ask({ partner: 'glencore' })).items).toHaveLength(1);
    expect((await ask({ partner: 'traxys' })).items).toHaveLength(0);
    expect((await ask({ material: 'M-0001' })).items).toHaveLength(1);
    expect((await ask({ material: 'no such material' })).items).toHaveLength(0);

    // a second contract, to see paging: limit 1 gives a cursor, the cursor gives the rest
    await call(s.t.app, s.t.env, 'POST', '/api/contracts', {
      cookie: s.cookie,
      body: {
        direction: 'purchase',
        partnerId: 'bp_glencore',
        startDate: '2019-01-01',
        endDate: '2019-12-31',
        currency: 'USD',
        postingDate: '2019-01-01',
        items: [{ materialId: 'mat_m0001', quantity: '10', unit: 'mt' }],
      },
    });
    const first = await ask({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.total).toBe(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await ask({ limit: 1, cursor: first.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
  });

  it('AC1: one contract in full, by number or by the counterparty number, with urls everywhere', async () => {
    await addAnalysis(s, specimen.lotId, 'qs_fa', { h2o: '46', ni: '40', co: '4' });
    for (const contract of ['PC000001', 'P118317', specimen.contractId]) {
      const { data, isError } = await h.callTool<{
        contract: Item;
        callOffs: Item[];
        deliveries: Item[];
        lots: Item[];
        analyses: Item[];
        invoices: Item[];
        activeQuality: { lotId: string; quality: unknown }[];
      }>(token, 'get_contract', { contract });
      expect(isError).toBe(false);
      expect(data.contract.id).toBe(specimen.contractId);
      expect(data.callOffs).toHaveLength(1);
      expect(data.deliveries).toHaveLength(1);
      expect(data.lots).toHaveLength(1);
      expect(data.analyses).toHaveLength(1);
      for (const record of [
        data.contract,
        ...data.callOffs,
        ...data.deliveries,
        ...data.lots,
        ...data.analyses,
      ]) {
        expect(record.url).toMatch(/^http:\/\/localhost\/process\//);
      }
      expect(data.activeQuality[0]?.lotId).toBe(specimen.lotId);
    }
    const missing = await h.callTool(token, 'get_contract', { contract: 'PC999999' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/no contract/i);
  });

  it('AC1: lists call-offs, deliveries, lots, analyses and invoices with urls', async () => {
    for (const kind of ['call_offs', 'deliveries', 'lots'] as const) {
      const { data } = await h.callTool<PageOf>(token, 'list_process_objects', { kind });
      expect(data.items).toHaveLength(1);
      expect(data.items[0]!.url).toMatch(/\/process\/purchasing\//);
    }
    const none = await h.callTool<PageOf>(token, 'list_process_objects', {
      kind: 'invoices',
      side: 'sales',
    });
    expect(none.data.items).toHaveLength(0);
  });

  it('AC1: search finds a contract by its counterparty number, a partner and a material', async () => {
    const { data } = await h.callTool<{ contracts: Item[]; partners: Item[]; materials: Item[] }>(
      token,
      'search',
      { query: 'P118317' }
    );
    expect(data.contracts.map((c) => c.id)).toEqual([specimen.contractId]);
    const byPartner = await h.callTool<{ partners: Item[]; contracts: Item[] }>(token, 'search', {
      query: 'glencore',
    });
    expect(byPartner.data.partners[0]?.url).toMatch(/\/master-data\/vendors\?edit=bp_glencore/);
    expect(byPartner.data.contracts).toHaveLength(1);
    const byMaterial = await h.callTool<{ materials: Item[] }>(token, 'search', {
      query: 'M-0001',
    });
    expect(byMaterial.data.materials).toHaveLength(1);
  });
});

describe('Claude read tools: master data and settings', () => {
  it('AC1: lists companies, materials, vendors and customers with urls', async () => {
    const companies = await h.callTool<PageOf>(token, 'list_companies');
    expect(companies.data.items.length).toBeGreaterThan(0);
    expect(companies.data.items[0]!.url).toMatch(/\/master-data\/companies\?edit=/);

    const materials = await h.callTool<PageOf<Item & { typicalAnalysis: unknown[] }>>(
      token,
      'list_materials',
      { search: 'M-0001' }
    );
    expect(materials.data.items).toHaveLength(1);
    expect(materials.data.items[0]!.typicalAnalysis.length).toBeGreaterThan(0);

    const vendors = await h.callTool<PageOf>(token, 'list_partners', { role: 'vendor' });
    expect(vendors.data.items.map((p) => p.id)).toContain('bp_glencore');
    const customers = await h.callTool<PageOf>(token, 'list_partners', { role: 'customer' });
    expect(customers.data.items.map((p) => p.id)).not.toContain('bp_glencore');
    expect(customers.data.items.length).toBeGreaterThan(0);
  });

  it('AC1: reads the settings: book metals, units of measure, rounding and tolerances', async () => {
    const { data } = await h.callTool<{
      testMode: boolean;
      bookMetals: unknown[];
      units: { code: string }[];
      rounding: unknown;
      parameters: { key: string; value: string }[];
    }>(token, 'get_settings');
    expect(data.units.map((u) => u.code)).toEqual(expect.arrayContaining(['kg', 'lb', 'mt']));
    expect(data.parameters.find((p) => p.key === 'three_way_match_tolerance_pct')?.value).toBe('5');
    expect(data.rounding).toBeTruthy();
    expect(data.testMode).toBe(false);
  });
});

describe('Claude read tools: prices and the Metal Report', () => {
  it('AC2: the Ni and Co prices of a date, in the reference unit and in USD/kg', async () => {
    const ni = await h.callTool<{ prices: Record<string, unknown>[] }>(token, 'get_prices', {
      metal: 'Ni',
      date: '2018-12-10',
    });
    expect(ni.data.prices).toHaveLength(1);
    expect(ni.data.prices[0]).toMatchObject({
      metal: 'Nickel',
      status: 'KNOWN',
      priceDate: '2018-12-10',
      unit: 'USD/t',
    });
    const usdPerT = Number(ni.data.prices[0]!.value);
    const usdPerKg = Number(ni.data.prices[0]!.valueUsdPerKg);
    expect(usdPerT).toBeCloseTo(usdPerKg * 1000, 1);

    const co = await h.callTool<{ prices: Record<string, unknown>[] }>(token, 'get_prices', {
      metal: 'cobalt',
      date: '2018-12-10',
    });
    expect(co.data.prices[0]).toMatchObject({ metal: 'Cobalt', unit: 'USD/lb' });
    expect(co.data.prices[0]!.url).toMatch(/\/market-data\/metals\//);

    // a Sunday: the last known price stands in, and says which day it is from
    const weekend = await h.callTool<{ prices: Record<string, unknown>[] }>(token, 'get_prices', {
      metal: 'Ni',
      date: '2018-12-09',
    });
    expect(weekend.data.prices[0]).toMatchObject({ status: 'LAST_KNOWN', date: '2018-12-09' });
    expect(weekend.data.prices[0]!.priceDate).not.toBe('2018-12-09');
  });

  it('AC4: a price that is not known comes back as null, not 0', async () => {
    const { data } = await h.callTool<{ prices: Record<string, unknown>[] }>(token, 'get_prices', {
      metal: 'Ni',
      date: '2018-01-02',
    });
    expect(data.prices[0]).toMatchObject({
      status: null,
      priceDate: null,
      value: null,
      valueUsdPerKg: null,
    });
    const unknown = await h.callTool(token, 'get_prices', {
      metal: 'Unobtainium',
      date: '2018-12-10',
    });
    expect(unknown.isError).toBe(true);
    const badDate = await h.callTool(token, 'get_prices', { metal: 'Ni', date: '10/12/2018' });
    expect(badDate.isError).toBe(true);
    expect(badDate.text).toMatch(/date/);
  });

  it('AC2: the Metal Report of the latest finished valuation run', async () => {
    const none = await h.callTool<{ run: unknown; reports: unknown[] }>(token, 'get_metal_report');
    expect(none.data.run).toBeNull();
    expect(none.data.reports).toEqual([]);

    const started = await call(s.t.app, s.t.env, 'POST', '/api/valuation-runs', {
      cookie: s.cookie,
      body: { runDate: '2018-12-31' },
    });
    expect(started.status).toBe(202);
    const { run } = (await started.json()) as { run: { id: string } };

    const runs = await h.callTool<PageOf<Item & { status: string }>>(token, 'list_valuation_runs');
    expect(runs.data.items.map((r) => r.id)).toContain(run.id);
    expect(runs.data.items[0]!.url).toBe(
      `http://localhost/process/hedging/reporting?run=${run.id}`
    );

    const report = await h.callTool<{
      run: { id: string; status: string };
      reports: {
        metal: string;
        rows: { key: string; kg: string | null; valueUsd: string | null }[];
      }[];
    }>(token, 'get_metal_report');
    expect(report.isError).toBe(false);
    expect(report.data.run).toMatchObject({ id: run.id, status: 'done' });
    expect(report.data.reports.map((r) => r.metal)).toEqual(
      expect.arrayContaining(['Nickel', 'Cobalt'])
    );
    const nickel = report.data.reports.find((r) => r.metal === 'Nickel')!;
    expect(nickel.rows.length).toBeGreaterThan(5);

    // the same report as the page shows, row for row
    const page = await call(s.t.app, s.t.env, 'GET', `/api/valuation-runs/${run.id}/report`, {
      cookie: s.cookie,
    });
    const fromPage = (await page.json()) as {
      reports: {
        metal: string;
        rows: { key: string; kg: string | null; valueUsd: string | null }[];
      }[];
    };
    const pageNickel = fromPage.reports.find((r) => r.metal === 'Nickel')!;
    expect(nickel.rows.map((r) => [r.key, r.kg, r.valueUsd])).toEqual(
      pageNickel.rows.map((r) => [r.key, r.kg, r.valueUsd])
    );

    const onlyCo = await h.callTool<{ reports: { metal: string }[] }>(token, 'get_metal_report', {
      runId: run.id,
      metal: 'cobalt',
    });
    expect(onlyCo.data.reports.map((r) => r.metal)).toEqual(['Cobalt']);
    const missing = await h.callTool(token, 'get_metal_report', { runId: 'vr_nope' });
    expect(missing.isError).toBe(true);
  });

  it('AC4: figures that have no value come back as null, not 0', async () => {
    await call(s.t.app, s.t.env, 'POST', '/api/valuation-runs', {
      cookie: s.cookie,
      body: { runDate: '2018-12-31' },
    });
    const { data } = await h.callTool<{
      reports: {
        rows: { kg: string | null; valueUsd: string | null; unitPrice: string | null }[];
      }[];
    }>(token, 'get_metal_report');
    const rows = data.reports.flatMap((r) => r.rows);
    // volume-only rows and headers have no value or unit price: null, never "0"
    expect(rows.some((r) => r.valueUsd === null || r.unitPrice === null)).toBe(true);
    for (const r of rows) {
      for (const figure of [r.kg, r.valueUsd, r.unitPrice]) {
        expect(figure === null || typeof figure === 'string').toBe(true);
      }
    }
  });
});

describe('Claude read tools: the tool list', () => {
  it('lists read-only tools as read-only, each with a JSON schema that takes organisationId', async () => {
    const list = await h.rpc('tools/list', {}, { token });
    const tools = (
      list.body.result as {
        tools: {
          name: string;
          inputSchema: { properties: Record<string, unknown> };
          annotations: { readOnlyHint: boolean; destructiveHint: boolean };
        }[];
      }
    ).tools;
    for (const read of readTools) {
      const tool = tools.find((t) => t.name === read.name)!;
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      if (read.scope === 'organisation') {
        expect(tool.inputSchema.properties).toHaveProperty('organisationId');
      }
    }
  });
});
