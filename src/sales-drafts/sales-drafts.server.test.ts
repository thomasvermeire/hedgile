import { beforeEach, describe, expect, it } from 'vitest';
import { confirmPartnerProposal } from '../laimon/partner-match.server';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { S118360_ESSENTIALS, S118360_POSTING_DATE } from './s118360.fixture';
import {
  createSalesDraft,
  discardSalesDraft,
  editClauses,
  getSalesDraft,
  sanitisePatch,
  sendChatMessage,
  SalesDraftClosedError,
  SalesDraftIncompleteError,
  setDraftCustomer,
  type SalesInterpreter,
} from './sales-drafts.server';

/** A fake Laimon: answers each message with the next prepared reading. */
function fakeInterpreter(...readings: unknown[]): SalesInterpreter & { calls: number } {
  let i = 0;
  return {
    calls: 0,
    async interpret() {
      this.calls += 1;
      return readings[i++] ?? {};
    },
  };
}

describe('sales contract drafts', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await db.exec(
      `INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'test', 'u1', 'a@x.test');`
    );
    await runSqlFile(db, 'db/reset-demo.sql');
    tenant = {
      db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'user',
    };
  });

  async function completeDraft(): Promise<string> {
    const id = await createSalesDraft(tenant, { postingDate: S118360_POSTING_DATE });
    await sendChatMessage(
      tenant,
      fakeInterpreter(S118360_ESSENTIALS),
      id,
      'Traxys wants M-0001 ...'
    );
    return id;
  }

  it('AC1 Laimon asks only for what is missing, turn after turn', async () => {
    const id = await createSalesDraft(tenant);
    const first = await sendChatMessage(
      tenant,
      fakeInterpreter({ customerName: 'Traxys', material: 'M-0001', quantityKg: 657407.4074 }),
      id,
      'Sell 657407.4074 kg of M-0001 to Traxys'
    );
    expect(first.draft.missing).toEqual(['tolerance', 'payable', 'qp', 'charges', 'dates']);
    expect(first.reply).toContain('tolerance');
    expect(first.reply).not.toMatch(/customer|material|quantity/);

    const second = await sendChatMessage(
      tenant,
      fakeInterpreter({
        tolerancePct: '5',
        payables: [{ metal: 'Nickel', pct: '72' }],
        qpRules: [
          {
            metal: 'Nickel',
            market: 'LME',
            reference: 'Daily Cash Settlement',
            type: 'AVG',
            formula: 'M+1',
          },
        ],
        shippingHandlingPerWmt: '80',
        treatmentPerWmt: '35',
      }),
      id,
      'tolerance 5, Ni payable 72, LME cash M+1, S&H 80 TC 35'
    );
    expect(second.draft.missing).toEqual(['dates']);
    expect(second.reply).toContain('delivery date');
    expect(second.reply).not.toMatch(/tolerance|payable|charges|quotational/);

    const third = await sendChatMessage(
      tenant,
      fakeInterpreter({ deliveryDate: '2018-12-13' }),
      id,
      'delivery 13 December 2018'
    );
    expect(third.draft.missing).toEqual([]);
    expect(third.reply).toMatch(/everything I need/);
    expect(third.draft.messages).toHaveLength(6);
  });

  it('AC1 a value Laimon read that is not valid is dropped and asked for again', async () => {
    const id = await createSalesDraft(tenant);
    const result = await sendChatMessage(
      tenant,
      fakeInterpreter({
        quantityKg: 'about 600 tonnes',
        deliveryDate: '2018-02-30',
        tolerancePct: '5',
      }),
      id,
      'roughly 600 t, delivery 30 Feb, tolerance 5'
    );
    expect(result.reply).toContain('could not read a valid value for: quantityKg, deliveryDate');
    expect(result.draft.missing).toContain('quantity');
    expect(result.draft.missing).toContain('dates');
    expect(result.draft.missing).not.toContain('tolerance');
  });

  it('sanitisePatch never takes ids from Laimon', () => {
    const { patch } = sanitisePatch({
      customerId: 'bp_other',
      materialId: 'mat_x',
      material: 'M-0001',
    });
    expect(patch).toEqual({ material: 'M-0001' });
  });

  it('AC2 the customer Traxys is matched to C000001 and its master data is used in the wording', async () => {
    const id = await createSalesDraft(tenant);
    const { draft, customerMatch } = await sendChatMessage(
      tenant,
      fakeInterpreter({ customerName: 'Traxys', material: 'M-0001' }),
      id,
      'customer is Traxys, material M-0001'
    );
    expect(customerMatch).toBeNull();
    expect(draft.customer?.number).toBe('C000001');
    expect(draft.essentials.customerName).toBe('Traxys Far East Limited');
    expect(draft.essentials.material).toBe('M-0001 Intermediate Product of Nickel Metallurgy');
    expect(draft.essentials.materialId).toBeTruthy();
    expect(draft.missing).not.toContain('customer');
    expect(draft.clauses.find((c) => c.id === 'parties')?.text).toContain(
      'Traxys Far East Limited (customer C000001)'
    );
  });

  it('AC2 an unknown customer is proposed, not created, and stays missing until confirmed', async () => {
    const id = await createSalesDraft(tenant);
    const result = await sendChatMessage(
      tenant,
      fakeInterpreter({ customerName: 'Rival Metals GmbH' }),
      id,
      'sell to Rival Metals GmbH'
    );
    expect(result.customerMatch?.status).toBe('proposed');
    expect(result.draft.customer).toBeNull();
    expect(result.draft.missing).toContain('customer');
    expect(result.reply).toContain('not in your customers yet');

    if (result.customerMatch?.status !== 'proposed') throw new Error('expected a proposal');
    const partnerId = await confirmPartnerProposal(
      tenant,
      'customer',
      result.customerMatch.proposal
    );
    const linked = await setDraftCustomer(tenant, id, partnerId);
    expect(linked.customer?.name).toBe('Rival Metals GmbH');
    expect(linked.missing).not.toContain('customer');
  });

  it("AC2 only one of the organisation's customers can be linked (not a vendor)", async () => {
    const id = await createSalesDraft(tenant);
    const vendor = await db.first<{ id: string }>(
      "SELECT id FROM business_partners WHERE role = 'vendor' LIMIT 1"
    );
    await expect(setDraftCustomer(tenant, id, vendor!.id)).rejects.toBeInstanceOf(
      SalesDraftIncompleteError
    );
  });

  it('AC1 (template) the draft carries the template clauses for the captured figures', async () => {
    const id = await completeDraft();
    const draft = (await getSalesDraft(tenant, id))!;
    expect(draft.clauses.map((c) => c.id)).toEqual([
      'parties',
      'material',
      'quantity',
      'payable',
      'quotational-period',
      'charges',
      'delivery',
      'currency',
    ]);
    expect(draft.clauses.find((c) => c.id === 'quantity')?.text).toContain('657,407.4074 kg');
    expect(draft.clauses.every((c) => !c.text.includes('[to be completed]'))).toBe(true);
  });

  it("AC2 (edit) the user edits wording in place; Laimon's later updates keep the edit", async () => {
    const id = await completeDraft();
    const edited = await editClauses(tenant, id, [
      { id: 'delivery', text: 'Delivered CIF Shanghai on 2018-12-13.' },
    ]);
    expect(edited.clauses.find((c) => c.id === 'delivery')).toMatchObject({
      text: 'Delivered CIF Shanghai on 2018-12-13.',
      edited: true,
    });
    expect(edited.clauses.filter((c) => c.edited)).toHaveLength(1);

    const later = await sendChatMessage(
      tenant,
      fakeInterpreter({ tolerancePct: '10' }),
      id,
      'make it 10%'
    );
    expect(later.draft.clauses.find((c) => c.id === 'delivery')?.text).toBe(
      'Delivered CIF Shanghai on 2018-12-13.'
    );
    expect(later.draft.clauses.find((c) => c.id === 'quantity')?.text).toContain(
      'plus or minus 10%'
    );
    await expect(editClauses(tenant, id, [{ id: 'nope', text: 'x' }])).rejects.toBeInstanceOf(
      SalesDraftIncompleteError
    );
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_id = $1 AND action = 'sales_draft.wording_edited'",
      [id]
    );
    expect(audit).toHaveLength(1);
  });

  it('a discarded draft is closed', async () => {
    const id = await createSalesDraft(tenant);
    expect(await discardSalesDraft(tenant, id)).toBe(true);
    expect(await discardSalesDraft(tenant, id)).toBe(false);
    await expect(sendChatMessage(tenant, fakeInterpreter({}), id, 'hello')).rejects.toBeInstanceOf(
      SalesDraftClosedError
    );
  });
});
