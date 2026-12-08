import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../test/db';
import { hedgileWithQuoteTable } from '../hedging/test-support';
import type { Tenant } from '../tenancy/tenant';
import { listEligibleLots, StrategicInputError } from './eligible.server';
import { COMPANY, makeLot } from './test-support';

describe('eligible lots for the strategic inventory', () => {
  let db: TestDb;
  let tenant: Tenant;
  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1: the company and the metal are picked, and refused when they are not the organisation’s', async () => {
    await makeLot(tenant, { deliveryDate: '2018-12-05' });
    expect(await listEligibleLots(tenant, COMPANY, 'Nickel')).toHaveLength(1);
    // a lower-case metal name is accepted, other companies and unknown metals are refused
    expect(await listEligibleLots(tenant, COMPANY, 'nickel')).toHaveLength(1);
    await expect(listEligibleLots(tenant, 'co_nobody', 'Nickel')).rejects.toBeInstanceOf(
      StrategicInputError
    );
    await expect(listEligibleLots(tenant, COMPANY, 'Unobtainium')).rejects.toMatchObject({
      field: 'metal',
    });
    // the lot holds cobalt too: the list is per metal
    expect(await listEligibleLots(tenant, COMPANY, 'Cobalt')).toHaveLength(1);
  });

  it('AC2: only purchased lots, final in quantity and in price, not yet strategic, cheapest first', async () => {
    // three purchased lots final in quantity, delivered in months that price differently
    const dec = await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    const nov = await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    const jan = await makeLot(tenant, { deliveryDate: '2019-01-07', nickelOnly: true });
    // excluded: no final analysis, a sales lot, and a lot whose price is not final yet
    const noFa = await makeLot(tenant, {
      deliveryDate: '2018-12-06',
      finalAnalysis: false,
      nickelOnly: true,
    });
    const sale = await makeLot(tenant, {
      deliveryDate: '2018-12-07',
      direction: 'sales',
      nickelOnly: true,
    });
    const unpriced = await makeLot(tenant, { deliveryDate: '2019-06-03', nickelOnly: true });

    const lots = await listEligibleLots(tenant, COMPANY, 'Nickel');
    const ids = lots.map((l) => l.lotId);
    expect(ids).toEqual(expect.arrayContaining([dec.lotId, nov.lotId, jan.lotId]));
    for (const excluded of [noFa.lotId, sale.lotId, unpriced.lotId]) {
      expect(ids).not.toContain(excluded);
    }
    expect(ids).toHaveLength(3);
    // sorted by price, low to high, and the prices really differ
    const prices = lots.map((l) => Number(l.unitPrice));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(new Set(prices).size).toBe(3);
    // each lot shows its metal kg and value
    const first = lots[0];
    expect(first?.metalKg).toBe('64800.00000');
    expect(first?.valueUsd).toBe((Number(first?.unitPrice) * 64800).toFixed(2));

    // a lot already strategic for the metal is no longer listed
    await db.execute(
      `INSERT INTO strategic_builds (id, organisation_id, number, company_id, metal, total_kg, total_value,
                                     auditor_notice_acknowledged, posting_date)
       VALUES ('sb_x', 'org_hedgile', 'SB000001', $1, 'Nickel', 1, 1, TRUE, '2019-01-01')`,
      [COMPANY]
    );
    await db.execute(
      `INSERT INTO strategic_build_lots (id, organisation_id, build_id, lot_id, lot_number, contract_number,
                                         metal, metal_kg, unit_price, value)
       VALUES ('sbl_x', 'org_hedgile', 'sb_x', $1, 'x', 'x', 'Nickel', 1, 1, 1)`,
      [first?.lotId]
    );
    const after = await listEligibleLots(tenant, COMPANY, 'Nickel');
    expect(after.map((l) => l.lotId)).not.toContain(first?.lotId);
    expect(after).toHaveLength(2);
  });

  it('AC2: a lot stored at another company’s plant is not listed for this company', async () => {
    await db.execute(
      `INSERT INTO companies (id, organisation_id, name) VALUES ('co_other', 'org_hedgile', 'Other Ltd')`
    );
    await db.execute(
      `INSERT INTO plants (id, organisation_id, company_id, internal_number, code, description)
       VALUES ('plt_o', 'org_hedgile', 'co_other', 1, 'O1', 'Other plant')`
    );
    await db.execute(
      `INSERT INTO storage_locations (id, organisation_id, plant_id, code, description)
       VALUES ('sloc_o', 'org_hedgile', 'plt_o', 'M', 'Other')`
    );
    const mine = await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    const theirs = await makeLot(tenant, {
      deliveryDate: '2018-11-05',
      nickelOnly: true,
      storageLocationId: 'sloc_o',
    });
    expect((await listEligibleLots(tenant, COMPANY, 'Nickel')).map((l) => l.lotId)).toEqual([
      mine.lotId,
    ]);
    expect((await listEligibleLots(tenant, 'co_other', 'Nickel')).map((l) => l.lotId)).toEqual([
      theirs.lotId,
    ]);
  });
});
