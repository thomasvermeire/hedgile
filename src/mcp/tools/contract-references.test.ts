/**
 * list_contracts' number filter and get_contract find a contract by every reference it carries:
 * the Hedgile number (PC000001), our reference (P118317), their contract number (54917731) and
 * their reference.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';
import { listContractsTool } from './contracts';

interface Page {
  items: { id: string; number: string; ourReference: string | null }[];
}

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let token: string;
let contractId: string;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute('UPDATE users SET issuer = $1', [provider.issuer]);
  h = harnessOn(s.t, provider);
  token = await h.token('u1');
  ({ contractId } = await createSpecimen(s));
  await s.t.db.execute(
    `UPDATE contracts SET our_reference = 'P118317', external_number = '54917731',
            counterparty_reference = 'GLN-REF-77' WHERE id = $1`,
    [contractId]
  );
});

const byNumber = async (number: string) =>
  (await h.callTool<Page>(token, 'list_contracts', { number })).data.items.map((c) => c.id);

describe('list_contracts number filter', () => {
  it('AC1 list_contracts with number set to the ourReference returns that contract', async () => {
    const { data, isError } = await h.callTool<Page>(token, 'list_contracts', {
      number: 'P118317',
    });
    expect(isError).toBe(false);
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      id: contractId,
      number: 'PC000001',
      ourReference: 'P118317',
    });
    // part of it, in any case
    expect(await byNumber('p1183')).toEqual([contractId]);
  });

  it('AC2 list_contracts with number set to the externalNumber or counterpartyReference returns the contract', async () => {
    expect(await byNumber('54917731')).toEqual([contractId]);
    expect(await byNumber('gln-ref-77')).toEqual([contractId]);
    expect(await byNumber('PC000001')).toEqual([contractId]);
    expect(await byNumber('no-such-reference')).toEqual([]);
  });

  it('AC1 get_contract finds the contract by its ourReference too', async () => {
    const one = await h.callTool<{ contract: { id: string } }>(token, 'get_contract', {
      contract: 'p118317',
    });
    expect(one.isError, one.text).toBe(false);
    expect(one.data.contract.id).toBe(contractId);
  });

  it('the description names our reference, their contract number and their reference', () => {
    const text = listContractsTool.description;
    expect(text).toMatch(/our reference \(P118317\)/);
    expect(text).toMatch(/their contract number \(54917731\)/);
    expect(text).toMatch(/their reference/);
    expect(text).not.toMatch(/counterparty number \(P118317\)/);
  });
});
