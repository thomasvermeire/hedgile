import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { addManualPrice, getPricePage } from './prices.server';
import { correctPrice } from './review.server';
import { tenantOf } from './test-support';
import type { UploadReport } from './types';
import { uploadPrices } from './upload.server';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';

describe('hand-changed prices are marked', () => {
  let db: TestDb;
  let tenant: Tenant;
  let bucket: ReturnType<typeof createTestR2>;

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    await db.execute("UPDATE users SET name = 'T. Vermeire' WHERE id = 'u1'");
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'admin');
    bucket = createTestR2();
    await db.execute(
      "DELETE FROM prices WHERE organisation_id = 'org_hedgile' AND metal_reference_id = $1 AND price_date >= '2018-12-31'",
      [LME]
    );
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
       VALUES ('prc_prev', 'org_hedgile', $1, '2018-12-31', 11.1, 'upload', '2026-12-01')`,
      [LME]
    );
  });

  afterEach(async () => {
    await db.close();
  });

  const upload = (csv: string) =>
    uploadPrices(
      tenant,
      bucket,
      {
        fileName: 'Metal Quote Table 2019.csv',
        contentType: 'text/csv',
        bytes: new TextEncoder().encode(csv).buffer as ArrayBuffer,
        referenceId: LME,
      },
      NOW
    );
  const csv = (value: string) => `Date,LME Nickel Cash Settlement (USD/t)\n02/01/2019,${value}\n`;
  const priceOn2019 = async () =>
    (await getPricePage(tenant, LME, NOW))?.prices.find((p) => p.date === '2019-01-02');

  it('AC5: correcting an uploaded price keeps what the file had, who changed it and when', async () => {
    await upload(csv('13000.00')); // 17% above the previous price: flagged
    const flagged = await priceOn2019();
    expect(flagged?.review?.status).toBe('flagged');
    expect(flagged?.adjustment).toBeNull();
    await correctPrice(tenant, flagged?.id as string, '11200.00', NOW);
    const after = await priceOn2019();
    expect(after?.value).toBe('11200.00');
    expect(after?.adjustment).toEqual({
      originalValue: '13000.00',
      by: 'T. Vermeire',
      at: '2026-12-08T10:00:00.000Z',
    });
    expect(after?.enteredBy).toBeNull();
  });

  it('AC6: a manual price knows who entered it and when; correcting it does not make it Adjusted', async () => {
    const id = (await addManualPrice(
      tenant,
      LME,
      { date: '2019-01-02', value: '13000.00' },
      NOW
    )) as string;
    const page = await priceOn2019();
    expect(page).toMatchObject({
      sourceType: 'manual',
      enteredBy: 'T. Vermeire',
      adjustment: null,
    });
    expect(page?.systemDate).toBeTruthy();
    await correctPrice(tenant, id, '11200.00', NOW);
    expect(await priceOn2019()).toMatchObject({
      sourceType: 'manual',
      enteredBy: 'T. Vermeire',
      adjustment: null,
    });
  });

  it('AC7: a later upload that differs from an adjusted price does not overwrite it: it is a conflict and the price stays Adjusted', async () => {
    await upload(csv('13000.00'));
    await correctPrice(tenant, (await priceOn2019())?.id as string, '11200.00', NOW);
    const report = (await upload(csv('13000.00'))) as UploadReport; // the original value again
    expect(report.added).toBe(0);
    expect(report.conflicts).toEqual([
      expect.objectContaining({
        existing: '11200.00',
        incoming: '13000.00',
        existingAdjusted: true,
      }),
    ]);
    const kept = await priceOn2019();
    expect(kept?.value).toBe('11200.00');
    expect(kept?.adjustment?.originalValue).toBe('13000.00');
    // the same file with the adjusted value changes nothing either
    const same = (await upload(csv('11200.00'))) as UploadReport;
    expect(same.kept).toBe(1);
    expect((await priceOn2019())?.adjustment).not.toBeNull();
  });

  it('AC7: a manual price is not overwritten by an upload either', async () => {
    await addManualPrice(tenant, LME, { date: '2019-01-02', value: '11150.00' }, NOW);
    const report = (await upload(csv('11160.00'))) as UploadReport;
    expect(report.conflicts).toEqual([
      expect.objectContaining({
        existing: '11150.00',
        existingSource: 'manual',
        existingAdjusted: false,
      }),
    ]);
    expect((await priceOn2019())?.value).toBe('11150.00');
  });
});
