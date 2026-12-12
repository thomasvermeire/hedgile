import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSpecimen,
  setupAppWith,
  specimenQuality,
  type Setup,
} from '../../checks/test-support';
import type { ProvenanceResult } from '../../provenance/provenance';
import { call, signedInCookie } from '../../test/context';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';
import { allTools, readTools } from './index';

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let ann: string;
let mia: string;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute("UPDATE users SET issuer = $1, name = 'Ann Admin' WHERE id = 'u1'", [
    provider.issuer,
  ]);
  h = harnessOn(s.t, provider);
  ann = await h.token('u1');
  await h.addUser({
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    sub: 'mia',
    email: 'mia@x.test',
    name: 'Mia Member',
    role: 'user',
  });
  mia = await h.token('mia');
});

const provenanceOf = async (objectType: string, objectId: string, field: string) => {
  const res = await call(
    s.t.app,
    s.t.env,
    'GET',
    `/api/provenance?objectType=${objectType}&objectId=${objectId}&field=${field}`,
    { cookie: s.cookie }
  );
  expect(res.status).toBe(200);
  return (await res.json()) as ProvenanceResult;
};

const auditRows = (objectType: string, objectId: string) =>
  s.t.db.query<{ action: string; userId: string | null; details: Record<string, unknown> | null }>(
    `SELECT action, user_id AS "userId", details FROM audit_log
      WHERE object_type = $1 AND object_id = $2 ORDER BY seq`,
    [objectType, objectId]
  );

describe('Claude write tools: under the user own name', () => {
  it("AC1: a price entered through Claude shows the user's name, not 'Claude', in its provenance", async () => {
    const { data, isError, text } = await h.callTool<{ id: string; url: string }>(
      ann,
      'add_price',
      {
        referenceId: 'ref_lme_ni_cash',
        date: '2019-01-02',
        value: '11450.5',
        postingDate: '2019-01-02',
      }
    );
    expect(isError, text).toBe(false);
    expect(data.url).toMatch(/\/market-data\/metals\/ref_lme_ni_cash$/);

    const why = await provenanceOf('price', data.id, 'value');
    expect(why.latest.userName).toBe('Ann Admin');
    expect(why.latest.userId).toBe('u1');
    // the trigger keeps its meaning; the way in is recorded as an input
    expect(why.latest.trigger).toBe('manual');
    expect(why.latest.mode).toBe('manual');
    expect(why.latest.inputs).toEqual([{ name: 'Entered via', value: 'Claude' }]);
    expect(JSON.stringify(why.latest)).not.toMatch(/"trigger":"claude"/);

    // the audit row is the user's, and says it came through Claude
    const audit = await auditRows('price', data.id);
    expect(audit.length).toBeGreaterThan(0);
    const entered = await s.t.db.query<{ userId: string; details: { via?: string } | null }>(
      `SELECT user_id AS "userId", details FROM audit_log WHERE object_id = $1 AND action = 'price.entered'`,
      [data.id]
    );
    expect(entered).toHaveLength(1);
    expect(entered[0]).toMatchObject({ userId: 'u1', details: { via: 'claude' } });

    // the same price typed in the browser has no marker
    const typed = await call(
      s.t.app,
      s.t.env,
      'POST',
      '/api/market-data/metals/ref_lme_ni_cash/prices',
      {
        cookie: s.cookie,
        body: { date: '2019-01-03', value: '11460', postingDate: '2019-01-03' },
      }
    );
    expect(typed.status).toBe(201);
    const typedId = ((await typed.json()) as { id: string }).id;
    expect((await provenanceOf('price', typedId, 'value')).latest.inputs).toBeNull();
  });

  it('AC1: a price the reference cannot take is refused with the screen message, and writes nothing', async () => {
    const sunday = await h.callTool(ann, 'add_price', {
      referenceId: 'ref_lme_ni_cash',
      date: '2019-01-06',
      value: '11000',
    });
    expect(sunday.isError).toBe(true);
    expect(sunday.text).toMatch(/does not publish/);
    const future = await h.callTool(ann, 'add_price', {
      referenceId: 'ref_lme_ni_cash',
      date: '2099-01-05',
      value: '11000',
    });
    expect(future.isError).toBe(true);
    const bad = await h.callTool(ann, 'add_price', {
      referenceId: 'ref_lme_ni_cash',
      date: '2019-01-02',
      value: 'abc',
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/value/);
    const unknown = await h.callTool(ann, 'add_price', {
      referenceId: 'ref_nope',
      date: '2019-01-02',
      value: '1',
    });
    expect(unknown.isError).toBe(true);
    expect(
      (
        await s.t.db.first<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM prices WHERE price_date = '2019-01-02'"
        )
      )?.n
    ).toBe(0);
  });

  it("AC1: master data created and changed through Claude is the user's own, with the screens' rules", async () => {
    const created = await h.callTool<{ id: string; url: string }>(mia, 'create_partner', {
      role: 'customer',
      partner: { name: 'Acme Metals', country: 'ch' },
    });
    expect(created.isError, created.text).toBe(false);
    expect(created.data.url).toMatch(/\/master-data\/customers\/bp_/);
    const list = await call(s.t.app, s.t.env, 'GET', `/api/partners/${created.data.id}`, {
      cookie: s.cookie,
    });
    expect(await list.json()).toMatchObject({
      name: 'Acme Metals',
      role: 'customer',
      country: 'CH',
    });
    const audit = await auditRows('business_partner', created.data.id);
    expect(audit[0]).toMatchObject({ action: 'customer.created', userId: 'usr_mia' });
    expect(audit[0]?.details).toMatchObject({ via: 'claude' });

    const updated = await h.callTool(mia, 'update_partner', {
      partnerId: created.data.id,
      partner: { name: 'Acme Metals BV', country: 'NL' },
    });
    expect(updated.isError, updated.text).toBe(false);
    const invalid = await h.callTool(mia, 'update_partner', {
      partnerId: created.data.id,
      partner: { name: '' },
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.text).toMatch(/Enter a name/);
    expect(
      (await h.callTool(mia, 'update_partner', { partnerId: 'bp_nope', partner: { name: 'x' } }))
        .isError
    ).toBe(true);

    const material = await h.callTool<{ id: string }>(mia, 'create_material', {
      material: { code: 'm-9', name: 'Test material', metal: 'Nickel' },
    });
    expect(material.isError, material.text).toBe(false);
    const duplicate = await h.callTool(mia, 'create_material', {
      material: { code: 'M-9', name: 'Again', metal: 'Nickel' },
    });
    expect(duplicate.isError).toBe(true);
    expect(duplicate.text).toMatch(/code/i);
    expect(
      (
        await h.callTool(mia, 'update_material', {
          materialId: material.data.id,
          material: { code: 'M-9', name: 'Renamed', metal: 'Nickel' },
        })
      ).isError
    ).toBe(false);

    const company = await h.callTool<{ id: string }>(mia, 'create_company', {
      company: { name: 'Claude Test BV', country: 'NL' },
    });
    expect(company.isError, company.text).toBe(false);
    expect(
      (
        await h.callTool(mia, 'update_company', {
          companyId: company.data.id,
          company: { name: 'Claude Test BV', country: 'BE' },
        })
      ).isError
    ).toBe(false);
  });

  it('AC1: a contract, call-off, delivery, lot and analysis registered through Claude behave as on the screens', async () => {
    const contract = await h.callTool<{ id: string; url: string }>(ann, 'create_contract', {
      contract: {
        direction: 'purchase',
        partnerId: 'bp_glencore',
        externalNumber: 'P118317',
        startDate: '2018-11-18',
        endDate: '2019-12-31',
        currency: 'USD',
        provisionalPct: '90',
        deliveryDate: '2018-12-13',
        postingDate: '2018-11-18',
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1643.51852',
            unit: 'mt',
            tolerancePct: '10',
            quality: specimenQuality,
            pricing: [
              {
                metalReferenceId: 'ref_lme_ni_cash',
                payablePct: '70',
                qpRule: 'first_n_business_days',
                qpN: 10,
                qpOffset: 1,
                quantity: '355000',
                unit: 'kg',
              },
            ],
          },
        ],
      },
    });
    expect(contract.isError, contract.text).toBe(false);
    expect(contract.data.url).toMatch(/\/process\/purchasing\/contracts\//);

    const detail = (await (
      await call(s.t.app, s.t.env, 'GET', `/api/contracts/${contract.data.id}`, {
        cookie: s.cookie,
      })
    ).json()) as { number: string; items: { id: string }[] };
    expect(detail.number).toBe('PC000001');

    const callOff = await h.callTool<{ id: string }>(ann, 'create_call_off', {
      callOff: {
        contractId: contract.data.id,
        itemId: detail.items[0]!.id,
        quantity: '1643.51852',
        unit: 'mt',
        callOffDate: '2018-11-18',
        postingDate: '2018-11-18',
      },
    });
    expect(callOff.isError, callOff.text).toBe(false);
    const delivery = await h.callTool<{ id: string }>(ann, 'create_delivery', {
      delivery: {
        callOffId: callOff.data.id,
        deliveryDate: '2018-12-13',
        postingDate: '2018-12-13',
      },
    });
    expect(delivery.isError, delivery.text).toBe(false);
    const lot = await h.callTool<{ id: string }>(ann, 'create_lot', {
      lot: {
        deliveryId: delivery.data.id,
        nww: '1826872',
        h2oPct: '48',
        deliveryDate: '2018-12-13',
        postingDate: '2018-12-13',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [{ element: 'Ni', percentage: '38.7' }],
      },
    });
    expect(lot.isError, lot.text).toBe(false);
    const analysis = await h.callTool<{ id: string }>(ann, 'create_analysis', {
      analysis: {
        lotId: lot.data.id,
        stageId: 'qs_fa',
        analysisDate: '2018-12-20',
        postingDate: '2018-12-20',
        elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
      },
    });
    expect(analysis.isError, analysis.text).toBe(false);

    // the contract page shows them, and the lot's figures carry the user's name
    const read = await h.callTool<{ lots: { id: string }[]; analyses: unknown[] }>(
      ann,
      'get_contract',
      {
        contract: 'P118317',
      }
    );
    expect(read.data.lots.map((l) => l.id)).toEqual([lot.data.id]);
    expect(read.data.analyses).toHaveLength(1);
    const lotWhy = await provenanceOf('lot', lot.data.id, 'nwwKg');
    expect(lotWhy.latest.userName).toBe('Ann Admin');

    // the screens' own validation: a second analysis of the same lot and stage, a bad posting date
    const again = await h.callTool(ann, 'create_analysis', {
      analysis: {
        lotId: lot.data.id,
        stageId: 'qs_fa',
        analysisDate: '2018-12-21',
        elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
      },
    });
    expect(again.isError).toBe(true);
    const future = await h.callTool(ann, 'create_call_off', {
      callOff: {
        contractId: contract.data.id,
        itemId: detail.items[0]!.id,
        quantity: '1',
        unit: 'mt',
        callOffDate: '2018-11-18',
        postingDate: '2099-01-01',
      },
    });
    expect(future.isError).toBe(true);
    expect(future.text).toMatch(/postingDate/);
  });
});

describe('Claude write tools: roles', () => {
  it('AC2: a member cannot change an admin-only setting through Claude; an admin can', async () => {
    const before = await h.callTool<{ parameters: { key: string; value: string }[] }>(
      mia,
      'get_settings'
    );
    expect(
      before.data.parameters.find((p) => p.key === 'three_way_match_tolerance_pct')?.value
    ).toBe('5');

    const refused = await h.callTool(mia, 'set_parameter', {
      key: 'three_way_match_tolerance_pct',
      value: 1,
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe('Only an admin can do this');
    const stillFive = await h.callTool<{ parameters: { key: string; value: string }[] }>(
      mia,
      'get_settings'
    );
    expect(
      stillFive.data.parameters.find((p) => p.key === 'three_way_match_tolerance_pct')?.value
    ).toBe('5');

    // the screens say the same: 403 for the member's browser call
    const browser = await call(
      s.t.app,
      s.t.env,
      'PUT',
      '/api/parameters/three_way_match_tolerance_pct',
      {
        cookie: await signedInCookie(s.t.env, 'usr_mia', 'org_hedgile'),
        body: { value: 1 },
      }
    );
    expect(browser.status).toBe(403);

    const done = await h.callTool<{ value: string }>(ann, 'set_parameter', {
      key: 'three_way_match_tolerance_pct',
      value: '2.5',
    });
    expect(done.isError, done.text).toBe(false);
    expect(done.data.value).toBe('2.5');
    const history = await auditRows('parameter', 'three_way_match_tolerance_pct');
    expect(history.at(-1)).toMatchObject({ action: 'parameter.changed', userId: 'u1' });
    expect(history.at(-1)?.details).toMatchObject({ oldValue: 5, newValue: 2.5, via: 'claude' });

    const invalid = await h.callTool(ann, 'set_parameter', {
      key: 'three_way_match_tolerance_pct',
      value: '-3',
    });
    expect(invalid.isError).toBe(true);
    const unknownKey = await h.callTool(ann, 'set_parameter', { key: 'nope', value: '1' });
    expect(unknownKey.isError).toBe(true);
  });

  it('AC5 get_settings returns quantity_display_decimals and set_parameter accepts it, for admins only', async () => {
    type Settings = { parameters: { key: string; label: string; unit: string; value: string }[] };
    const read = async (token: string) =>
      (await h.callTool<Settings>(token, 'get_settings')).data.parameters.find(
        (p) => p.key === 'quantity_display_decimals'
      );
    expect(await read(mia)).toMatchObject({
      label: 'Quantity decimals on Pricing and Hedging lines',
      unit: 'decimals',
      value: '3',
    });

    const refused = await h.callTool(mia, 'set_parameter', {
      key: 'quantity_display_decimals',
      value: 2,
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe('Only an admin can do this');
    expect((await read(ann))?.value).toBe('3');

    const done = await h.callTool<{ value: string }>(ann, 'set_parameter', {
      key: 'quantity_display_decimals',
      value: '2',
    });
    expect(done.isError, done.text).toBe(false);
    expect(done.data.value).toBe('2');
    expect((await read(mia))?.value).toBe('2');
    const history = await auditRows('parameter', 'quantity_display_decimals');
    expect(history.at(-1)).toMatchObject({ action: 'parameter.changed', userId: 'u1' });
    expect(history.at(-1)?.details).toMatchObject({ oldValue: 3, newValue: 2, via: 'claude' });
  });

  it('AC2: a person who lost their membership or was disabled cannot write', async () => {
    await s.t.db.execute("UPDATE users SET disabled_at = now() WHERE id = 'usr_mia'");
    const res = await h.rpc(
      'tools/call',
      { name: 'create_partner', arguments: { role: 'vendor', partner: { name: 'Nope' } } },
      { token: mia }
    );
    expect(res.status).toBe(403);
    expect(
      (
        await s.t.db.first<{ n: number }>(
          "SELECT COUNT(*)::int AS n FROM business_partners WHERE name = 'Nope'"
        )
      )?.n
    ).toBe(0);
  });
});

describe('Claude write tools: what Claude cannot do', () => {
  it('AC3: there is no delete, archive, disable, role or export tool', async () => {
    const list = await h.rpc('tools/list', {}, { token: ann });
    const names = (list.body.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((n) => /delete|remove|archive|disable|role|export/i.test(n))).toEqual([]);
    // the full set is deliberate: a new tool has to be added here on purpose
    expect(names.sort()).toEqual(
      [
        'whoami',
        'get_help',
        'get_settings',
        'list_companies',
        'list_materials',
        'list_partners',
        'get_prices',
        'list_contracts',
        'get_contract',
        'search',
        'list_process_objects',
        'list_valuation_runs',
        'get_metal_report',
        'list_document_kinds',
        'list_reading_rules',
        'list_documents',
        'get_document',
        'create_partner',
        'update_partner',
        'create_material',
        'update_material',
        'create_company',
        'update_company',
        'add_price',
        'create_contract',
        'create_call_off',
        'create_delivery',
        'create_lot',
        'create_analysis',
        'start_valuation_run',
        'set_parameter',
        'create_document_draft',
        'add_reading_rule',
        'update_reading_rule',
      ].sort()
    );
    // reads are read-only, nothing is marked destructive
    const annotations = (
      list.body.result as {
        tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
      }
    ).tools;
    for (const tool of annotations) {
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.annotations.readOnlyHint).toBe(readTools.some((r) => r.name === tool.name));
    }
    expect(allTools.every((t) => t.name === t.name.toLowerCase())).toBe(true);
  });
});

describe('Claude write tools: valuation runs', () => {
  it('AC4: starting a valuation run through Claude gives the same result as the button', async () => {
    await createSpecimen(s);

    const button = await call(s.t.app, s.t.env, 'POST', '/api/valuation-runs', {
      cookie: s.cookie,
      body: { runDate: '2018-12-31' },
    });
    expect(button.status).toBe(202);
    const buttonRun = ((await button.json()) as { run: { id: string } }).run.id;

    const started = await h.callTool<{
      run: { id: string; status: string; startedBy: string };
      url: string;
    }>(ann, 'start_valuation_run', { runDate: '2018-12-31' });
    expect(started.isError, started.text).toBe(false);
    expect(started.data.url).toContain(`/process/hedging/reporting?run=${started.data.run.id}`);
    expect(started.data.run.startedBy).toBe('u1');

    const reportOf = async (runId: string) => {
      const res = await call(s.t.app, s.t.env, 'GET', `/api/valuation-runs/${runId}/report`, {
        cookie: s.cookie,
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        run: { status: string; valuationMethod: string; scope: unknown; runDate: string };
        reports: { metal: string; rows: unknown[] }[];
      };
      return {
        run: [body.run.status, body.run.valuationMethod, body.run.scope, body.run.runDate],
        reports: body.reports,
      };
    };
    const viaButton = await reportOf(buttonRun);
    const viaClaude = await reportOf(started.data.run.id);
    expect(viaClaude.run).toEqual(viaButton.run);
    expect(viaClaude.run[0]).toBe('done');
    expect(viaClaude.reports.length).toBeGreaterThan(0);
    expect(viaClaude.reports).toEqual(viaButton.reports);

    // and the read tool shows the figures of the newest run
    const read = await h.callTool<{ run: { id: string } }>(ann, 'get_metal_report');
    expect(read.data.run.id).toBe(started.data.run.id);

    const audit = await auditRows('valuation_run', started.data.run.id);
    expect(audit[0]).toMatchObject({ action: 'valuation_run.started', userId: 'u1' });
    expect(audit[0]?.details).toMatchObject({ via: 'claude' });
  });

  it('AC4: a run Claude cannot start is refused with the screen message', async () => {
    const bad = await h.callTool(ann, 'start_valuation_run', { runDate: '31/12/2018' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/runDate/);
    const noContract = await h.callTool(ann, 'start_valuation_run', {
      runDate: '2018-12-31',
      scope: { contractId: 'con_nope' },
    });
    expect(noContract.isError).toBe(true);
    expect(noContract.text).toMatch(/contract/i);
  });
});
