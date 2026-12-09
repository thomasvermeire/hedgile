/** AC3 of the connector stories: a person of another organisation sees no Hedgile data through any tool. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { uploadDocument } from '../../laimon/drafts.server';
import { addReadingRule } from '../../reading-rules/rules.server';
import { call } from '../../test/context';
import { createFakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';
import { allTools } from './index';
import { toolProbes, type HedgileIds } from './isolation-probes';

let s: Setup;
let h: McpHarness;
let ids: HedgileIds;
let bob: string;
let ann: string;

/** Everything that identifies Hedgile's records or master data. */
const hedgileMarks = (ids: HedgileIds) => [
  'P118317',
  'PC000001',
  'Glencore',
  'bp_glencore',
  'Hedgile Limited',
  ids.contractId,
  ids.itemId,
  ids.callOffId,
  ids.deliveryId,
  ids.lotId,
  ids.runId,
  ids.documentId,
  ids.ruleId,
  'Hedgile secret rule',
  'Hedgile secret.pdf',
  'M-0001',
  'ref_lme_ni_cash',
  'org_hedgile',
];

beforeEach(async () => {
  const provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute('UPDATE users SET issuer = $1', [provider.issuer]);
  h = harnessOn(s.t, provider);
  const specimen = await createSpecimen(s);
  await s.t.db.execute("UPDATE contracts SET external_number = 'P118317' WHERE id = $1", [
    specimen.contractId,
  ]);
  const run = await call(s.t.app, s.t.env, 'POST', '/api/valuation-runs', {
    cookie: s.cookie,
    body: { runDate: '2018-12-31' },
  });
  const ruleId = (
    await addReadingRule(
      {
        db: s.t.db,
        organisationId: 'org_hedgile',
        organisationName: 'Hedgile',
        userId: 'u1',
        email: 'a@x.test',
        userName: null,
        role: 'admin',
      },
      {
        kind: 'purchase_contract',
        instruction: 'Hedgile secret rule',
        example: null,
        partnerId: 'bp_glencore',
        sourceDraftId: null,
      }
    )
  ).id;
  ids = {
    ruleId,
    contractId: specimen.contractId,
    itemId: specimen.itemId,
    callOffId: specimen.callOffId,
    deliveryId: specimen.deliveryId,
    lotId: specimen.lotId,
    runId: ((await run.json()) as { run: { id: string } }).run.id,
    documentId: (
      await uploadDocument(
        {
          db: s.t.db,
          organisationId: 'org_hedgile',
          organisationName: 'Hedgile',
          userId: 'u1',
          email: 'a@x.test',
          userName: null,
          role: 'admin',
        },
        s.t.env.ATTACHMENTS,
        new File(['%PDF-1.7\nx'], 'Hedgile secret.pdf', { type: 'application/pdf' })
      )
    ).id,
  };
  await h.addUser({
    orgId: 'org_rival',
    orgName: 'Rival',
    sub: 'bob',
    email: 'bob@rival.test',
    name: 'Bob',
  });
  bob = await h.token('bob');
  ann = await h.token('u1');
});

describe('Claude tools stay inside the caller organisation', () => {
  it('AC3: every tool has an isolation probe', () => {
    const probes = toolProbes(ids);
    expect(allTools.map((t) => t.name).filter((name) => !probes[name])).toEqual([]);
    expect(Object.keys(probes).filter((name) => !allTools.some((t) => t.name === name))).toEqual(
      []
    );
  });

  it('AC3: the same probes find the data when the caller is in Hedgile (the probes are not empty)', async () => {
    const found = [
      'list_contracts',
      'get_contract',
      'search',
      'list_partners',
      'get_metal_report',
      'list_documents',
      'get_document',
      'list_reading_rules',
      'list_document_kinds',
    ];
    for (const name of found) {
      const probes = toolProbes(ids)[name] ?? [];
      const texts = await Promise.all(probes.map((p) => h.callTool(ann, name, p)));
      expect(texts.some((r) => hedgileMarks(ids).some((m) => r.text.includes(m)))).toBe(true);
    }
  });

  it("AC3: no tool shows a person of another organisation anything of Hedgile's", async () => {
    for (const [name, probes] of Object.entries(toolProbes(ids))) {
      for (const probe of probes) {
        const result = await h.callTool(bob, name, probe);
        // an error may repeat what was asked ("There is no contract PC000001"); that is not a leak
        let text = result.text;
        for (const asked of Object.values(probe)) {
          if (typeof asked === 'string') text = text.split(asked).join('<asked>');
        }
        for (const mark of hedgileMarks(ids)) {
          expect(text, `${name} ${JSON.stringify(probe)} leaked ${mark}`).not.toContain(mark);
        }
      }
    }
  });

  it("AC3: asking for Hedgile's records by id fails as if they did not exist", async () => {
    const contract = await h.callTool(bob, 'get_contract', { contract: ids.contractId });
    expect(contract.isError).toBe(true);
    const report = await h.callTool(bob, 'get_metal_report', { runId: ids.runId });
    expect(report.isError).toBe(true);
    const prices = await h.callTool(bob, 'get_prices', {
      date: '2018-12-10',
      referenceId: 'ref_lme_ni_cash',
    });
    expect(prices.isError).toBe(true);
  });

  it('AC3: naming Hedgile as the organisation is refused for a person who is not a member', async () => {
    for (const tool of allTools.filter((t) => t.scope === 'organisation')) {
      const result = await h.callTool(bob, tool.name, { organisationId: 'org_hedgile' });
      expect(result.isError, tool.name).toBe(true);
      expect(result.text).toMatch(/not a member/);
    }
  });

  it("AC3: nothing the probes of the write tools tried changed Hedgile's data", async () => {
    const count = async (table: string) =>
      (
        await s.t.db.first<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM ${table} WHERE organisation_id = 'org_hedgile'`
        )
      )?.n;
    const tables = [
      'business_partners',
      'materials',
      'companies',
      'prices',
      'contracts',
      'call_offs',
      'deliveries',
      'lots',
      'analyses',
      'valuation_runs',
      'organisation_parameters',
      'extraction_drafts',
      'reading_rules',
    ];
    const before = await Promise.all(tables.map(count));
    const names = async () =>
      s.t.db.query(
        `SELECT 'p' AS k, name FROM business_partners WHERE id = 'bp_glencore'
         UNION ALL SELECT 'm', name FROM materials WHERE id = 'mat_m0001'
         UNION ALL SELECT 'c', name FROM companies WHERE id = 'co_hedgile_limited'`
      );
    const namesBefore = await names();
    for (const [name, probes] of Object.entries(toolProbes(ids))) {
      if (allTools.find((t) => t.name === name)?.readOnly) continue;
      for (const probe of probes) await h.callTool(bob, name, probe);
    }
    expect(await Promise.all(tables.map(count))).toEqual(before);
    expect(await names()).toEqual(namesBefore);
  });
});
