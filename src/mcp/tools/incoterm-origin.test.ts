import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

interface Row {
  id: string;
  incoterm: string | null;
  incotermPlace: string | null;
  incotermVersion: string | null;
  materials: { originCountry: string | null; originText: string | null }[];
}

let s: Setup;
let h: McpHarness;
let token: string;
let contractId: string;
let provider: FakeLaimonId;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute('UPDATE users SET issuer = $1', [provider.issuer]);
  h = harnessOn(s.t, provider);
  token = await h.token('u1');
  contractId = (await createSpecimen(s)).contractId;
});

describe('Claude read tools: incoterm and origin', () => {
  it('AC5 get_contract and list_contracts return null for a contract without them', async () => {
    const one = await h.callTool<{
      contract: Row;
    }>(token, 'get_contract', { contract: contractId });
    expect(one.data.contract).toMatchObject({
      incoterm: null,
      incotermPlace: null,
      incotermVersion: null,
    });
    const list = await h.callTool<{ items: Row[] }>(token, 'list_contracts', {});
    expect(list.data.items[0]).toMatchObject({ incoterm: null });
    expect(list.data.items[0]?.materials[0]).toMatchObject({ originCountry: null });
  });

  it('AC5 get_contract and list_contracts return the incoterm and the origin', async () => {
    await s.t.db.execute(
      `UPDATE contracts SET incoterm = 'FOB', incoterm_place = 'Port of Prony Bay, New Caledonia',
                            incoterm_version = '2020' WHERE id = $1`,
      [contractId]
    );
    await s.t.db.execute(
      `UPDATE contract_items SET origin_country = 'NC', origin_text = 'New Caledonia' WHERE contract_id = $1`,
      [contractId]
    );
    const one = await h.callTool<{
      contract: Row & { items: { originCountry: string | null; originText: string | null }[] };
    }>(token, 'get_contract', { contract: contractId });
    expect(one.isError).toBe(false);
    expect(one.data.contract).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
    });
    expect(one.data.contract.items[0]).toMatchObject({
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
    const list = await h.callTool<{ items: Row[] }>(token, 'list_contracts', {});
    expect(list.data.items[0]).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
    });
    expect(list.data.items[0]?.materials[0]).toMatchObject({
      originCountry: 'NC',
      originText: 'New Caledonia',
    });
  });
});
