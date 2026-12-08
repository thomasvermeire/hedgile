import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hedgileWithQuoteTable } from '../hedging/test-support';
import { LaimonUnavailableError } from '../laimon/claude.server';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { bookBuild, getBuild, updateBuildMemo } from './build.server';
import { listEligibleLots } from './eligible.server';
import { draftMemo, getPipeline } from './memo.server';
import { COMPANY, makeLot } from './test-support';

describe('auditor memo for the strategic inventory increase', () => {
  let db: TestDb;
  let tenant: Tenant;
  let lotIds: string[];

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    // purchases (two lots), a sale of the metal, and a purchase not yet delivered
    await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    await makeLot(tenant, { deliveryDate: '2018-12-07', nickelOnly: true, direction: 'sales' });
    await makeLot(tenant, { deliveryDate: '2019-06-03', nickelOnly: true, finalAnalysis: false });
    lotIds = (await listEligibleLots(tenant, COMPANY, 'Nickel')).map((l) => l.lotId);
  });
  afterEach(async () => {
    await db.close();
  });

  const selection = () => ({ companyId: COMPANY, metal: 'Nickel', lotIds: lotIds.slice(0, 1) });

  it('AC1: the memo is written from the full purchase-to-sale pipeline of the metal for the company', async () => {
    const pipeline = await getPipeline(tenant, COMPANY, 'Nickel', '2019-01-31');
    // three purchase contracts (129,600 kg of nickel each: the lot plus the rest of the contract) and one
    // sale of 129,600 kg; the June contract is not delivered yet
    expect(pipeline.purchases).toEqual({
      contracts: 3,
      deliveredKg: '259200.00000',
      notDeliveredKg: '129600.00000',
      totalKg: '388800.00000',
    });
    expect(pipeline.sales).toMatchObject({ contracts: 1, deliveredKg: '129600.00000' });
    expect(pipeline.stockKg).toBe('129600.00000');
    expect(pipeline.strategicKg).toBe('0.00000');

    const prompts: string[] = [];
    const draft = await draftMemo(
      tenant,
      async (prompt) => {
        prompts.push(prompt);
        return 'The increase is justified by the pipeline.';
      },
      selection(),
      '2019-01-31'
    );
    expect(draft.source).toBe('laimon');
    expect(draft.memo).toBe('The increase is justified by the pipeline.');
    // Laimon is given the figures of purchases, sales, stock and the selected lot, and is told not to invent any
    const prompt = prompts[0] ?? '';
    expect(prompt).toContain('388800.00000 kg of metal in total');
    expect(prompt).toContain('Sales: 1 contract(s), 129600.00000 kg');
    expect(prompt).toContain('Stock before this build-up');
    expect(prompt).toContain(`Total: 64800.00000 kg of Nickel`);
    expect(prompt).toMatch(/never invent or calculate other figures/);
    // nothing is stored by drafting
    expect((await getPipeline(tenant, COMPANY, 'Nickel', '2019-01-31')).strategicKg).toBe(
      '0.00000'
    );
  });

  it('AC1: without Laimon the memo is Hedgile’s own, from the same figures', async () => {
    const draft = await draftMemo(
      tenant,
      async () => {
        throw new LaimonUnavailableError();
      },
      selection(),
      '2019-01-31'
    );
    expect(draft.source).toBe('rules');
    expect(draft.memo).toContain('Nickel');
    expect(draft.memo).toContain('388800.00000 kg');
    expect(draft.memo).toContain('64800.00000 kg');
    expect(draft.memo).toContain('The auditor must approve');
    // an empty answer also falls back
    const empty = await draftMemo(tenant, async () => '  ', selection(), '2019-01-31');
    expect(empty.source).toBe('rules');
    // an unexpected error is not swallowed
    await expect(
      draftMemo(
        tenant,
        async () => {
          throw new TypeError('boom');
        },
        selection(),
        '2019-01-31'
      )
    ).rejects.toThrow('boom');
  });

  it('AC2: the user edits the memo and it is stored with the build-up (and can be edited again)', async () => {
    const draft = await draftMemo(tenant, async () => 'Laimon text', selection(), '2019-01-31');
    const edited = `${draft.memo} We also hold a sales contract for this metal.`;
    const id = await bookBuild(
      tenant,
      { ...selection(), auditorNoticeAcknowledged: true, memo: edited, memoSource: 'user' },
      '2019-01-31'
    );
    expect(await getBuild(tenant, id)).toMatchObject({ memo: edited, memoSource: 'user' });
    // unedited Laimon text keeps its source
    const next = await bookBuild(
      tenant,
      {
        companyId: COMPANY,
        metal: 'Nickel',
        lotIds: lotIds.slice(1, 2),
        auditorNoticeAcknowledged: true,
        memo: 'Laimon text',
        memoSource: 'laimon',
      },
      '2019-01-31'
    );
    expect((await getBuild(tenant, next))?.memoSource).toBe('laimon');
    expect((await updateBuildMemo(tenant, next, 'Reworded'))?.memo).toBe('Reworded');
    // the pipeline now counts what is strategic
    expect((await getPipeline(tenant, COMPANY, 'Nickel', '2019-01-31')).strategicKg).toBe(
      '129600.00000'
    );
  });
});
