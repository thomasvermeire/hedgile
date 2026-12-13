import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { createContract, getContract, updateContract } from '../contracts/contracts.server';
import { NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { createCallOff, createDelivery, listCallOffs } from './deliveries.server';
import { DeliveryInputError } from './deliveries.server';

const nickel = {
  metalReferenceId: NICKEL_REF,
  payablePct: '70',
  qpRule: 'month_average',
  qpOffset: 1,
};

/** Glencore P118317: 355 mt contained Ni, 20 % at the seller's option, delivery 2018-12-15. */
function glencore(extra: Record<string, unknown> = {}, item: Record<string, unknown> = {}) {
  return {
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: '2018-11-18',
    endDate: '2019-04-30',
    currency: 'USD',
    deliveryDate: '2018-12-15',
    items: [
      {
        materialId: 'mat_m0001',
        quantity: '355',
        unit: 'mt',
        tolerancePct: '20',
        toleranceOption: 'seller',
        quantityBasis: 'contained_metal',
        quantityBasisElement: 'Ni',
        quality: [
          { element: 'H2O', percentage: '46', basis: 'NWW' },
          { element: 'Ni', percentage: '40', basis: 'NDW' },
          { element: 'Co', percentage: '4', basis: 'NDW' },
        ],
        pricing: [nickel],
        ...item,
      },
    ],
    ...extra,
  };
}

describe('contract type and the automatic call-off of a spot contract', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const create = (input: Record<string, unknown>) => createContract(tenant, input, '2018-11-18');
  const callOffs = (contractId: string) => listCallOffs(tenant, { contractId });
  const itemOf = async (contractId: string) => (await getContract(tenant, contractId))!.items[0]!;

  it('AC1 a contract stores spot or term, an existing one reads null, and another value is refused', async () => {
    const spot = await create(glencore({ contractType: 'spot' }));
    const term = await create(glencore({ contractType: 'term' }));
    const none = await create(glencore());
    expect((await getContract(tenant, spot))?.contractType).toBe('spot');
    expect((await getContract(tenant, term))?.contractType).toBe('term');
    expect((await getContract(tenant, none))?.contractType).toBeNull();
    // a contract written before the column (no value) is null, never a default
    await db.execute('UPDATE contracts SET contract_type = NULL WHERE id = $1', [term]);
    expect((await getContract(tenant, term))?.contractType).toBeNull();
    await expect(create(glencore({ contractType: 'frame' }))).rejects.toBeInstanceOf(ZodError);
    await expect(
      db.execute("UPDATE contracts SET contract_type = 'x' WHERE id = $1", [spot])
    ).rejects.toThrow();
    expect(await updateContract(tenant, spot, glencore({ contractType: 'term' }))).toBe(true);
    expect((await getContract(tenant, spot))?.contractType).toBe('term');
  });

  it('AC4 saving a spot contract creates one automatic call-off per item that references the item', async () => {
    const id = await create(glencore({ contractType: 'spot' }, {}));
    const [co] = await callOffs(id);
    const item = await itemOf(id);
    expect(await callOffs(id)).toHaveLength(1);
    expect(co).toMatchObject({
      number: 'PC000001/01',
      itemId: item.id,
      automatic: true,
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      toleranceOption: 'seller',
      callOffDate: '2018-12-15',
      postingDate: '2018-11-18',
      changeFlagged: false,
    });
    const audit = await db.query<{ action: string; details: { automatic?: boolean } }>(
      "SELECT action, details FROM audit_log WHERE object_id = $1 AND action = 'call_off.created'",
      [co!.id]
    );
    expect(audit[0]?.details.automatic).toBe(true);
  });

  it('AC4 a contract with two items gets two call-offs, saving again creates no second one, and the start date stands in for a missing delivery date', async () => {
    const two = glencore({ contractType: 'spot', deliveryDate: null });
    const first = (two.items as Record<string, unknown>[])[0]!;
    (two.items as Record<string, unknown>[]).push({
      ...first,
      quantity: '100',
      quantityBasis: null,
      quantityBasisElement: null,
      toleranceOption: null,
    });
    const id = await create(two);
    const made = await callOffs(id);
    expect(made.map((c) => c.number)).toEqual(['PC000001/01', 'PC000001/02']);
    expect(made.map((c) => c.callOffDate)).toEqual(['2018-11-18', '2018-11-18']);
    expect(new Set(made.map((c) => c.itemId)).size).toBe(2);
    await updateContract(tenant, id, two);
    await updateContract(tenant, id, two);
    expect(await callOffs(id)).toHaveLength(2);
    // the database refuses a second automatic call-off of one item
    await expect(
      db.execute(
        `INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date, posting_date, automatic)
         VALUES ('co_dup', 'org_hedgile', $1, $2, 'x/99', 1, 'mt', '2018-12-15', '2018-12-15', true)`,
        [id, made[0]!.itemId]
      )
    ).rejects.toThrow();
  });

  it('AC4 a term contract and a contract with no type get no automatic call-off; setting it to spot creates it', async () => {
    const term = await create(glencore({ contractType: 'term' }));
    const none = await create(glencore());
    expect(await callOffs(term)).toHaveLength(0);
    expect(await callOffs(none)).toHaveLength(0);
    await updateContract(tenant, none, glencore({ contractType: 'spot' }));
    expect(await callOffs(none)).toHaveLength(1);
    // spot -> term leaves the call-off it has
    await updateContract(tenant, none, glencore({ contractType: 'term' }));
    expect(await callOffs(none)).toHaveLength(1);
  });

  it('AC5 changing the item updates its automatic call-off while it has no delivery', async () => {
    const id = await create(glencore({ contractType: 'spot' }));
    await updateContract(
      tenant,
      id,
      glencore(
        { contractType: 'spot', deliveryDate: '2018-12-20' },
        { quantity: '400', quantityBasis: 'dry_product', quantityBasisElement: null }
      )
    );
    const [co] = await callOffs(id);
    expect(await callOffs(id)).toHaveLength(1);
    expect(co).toMatchObject({
      quantity: '400',
      quantityBasis: 'dry_product',
      quantityBasisElement: null,
      callOffDate: '2018-12-20',
      changeFlagged: false,
    });
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_id = $1 AND action = 'call_off.auto_updated'",
      [co!.id]
    );
    expect(audit).toHaveLength(1);
  });

  it('AC5 once a delivery exists a change is flagged, with a notice, and not applied', async () => {
    const id = await create(glencore({ contractType: 'spot' }));
    const [co] = await callOffs(id);
    await createDelivery(tenant, { callOffId: co!.id, deliveryDate: '2018-12-13' }, '2018-12-13');
    tenant.notices = [];
    await updateContract(tenant, id, glencore({ contractType: 'spot' }, { quantity: '400' }));
    const [after] = await callOffs(id);
    expect(after).toMatchObject({ quantity: '355', changeFlagged: true });
    expect(tenant.notices.some((n) => n.title.includes('PC000001/01'))).toBe(true);
    // the item itself did change
    expect((await itemOf(id)).quantity).toBe('400');
  });

  it('AC6 a manual call-off on a spot contract is refused naming the automatic one; term contracts keep manual call-offs', async () => {
    const spot = await create(glencore({ contractType: 'spot' }));
    const input = (contractId: string, itemId: string) => ({
      contractId,
      itemId,
      quantity: '100',
      unit: 'mt',
      callOffDate: '2018-12-01',
    });
    const error = await createCallOff(
      tenant,
      input(spot, (await itemOf(spot)).id),
      '2018-12-01'
    ).catch((e) => e);
    expect(error).toBeInstanceOf(DeliveryInputError);
    expect(error.field).toBe('contractId');
    expect(error.message).toContain('PC000001/01');
    expect(await callOffs(spot)).toHaveLength(1);

    const term = await create(glencore({ contractType: 'term' }));
    const none = await create(glencore());
    for (const id of [term, none]) {
      await createCallOff(tenant, input(id, (await itemOf(id)).id), '2018-12-01');
      expect(await callOffs(id)).toMatchObject([{ automatic: false, quantity: '100' }]);
    }
  });
});
