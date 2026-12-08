/**
 * The ready-made upload file for the hackathon (`demo/metal-quote-table-2019.csv`): the owner's workbook
 * quotes from 02/01 to 30/09/2019 (the workbook has none in October), nickel in USD/t and cobalt in
 * USD/lb. It must upload into the demo organisation without a skip or conflict, keep the January
 * prices typed in by hand, and give the January nickel average of the story, 11,454.55 USD/t.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { LME_NICKEL_JANUARY_2019 } from './metal-quote-table-2019-01';
import { addManualPrice } from './prices.server';
import { tenantOf } from './test-support';
import { uploadPrices } from './upload.server';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';
const FILE = readFileSync(
  new URL('../../demo/metal-quote-table-2019.csv', import.meta.url),
  'utf8'
);
const LINES = FILE.trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','));
const NICKEL_DAYS = LINES.filter((c) => c[1] !== '').length;
const COBALT_DAYS = LINES.filter((c) => c[2] !== '').length;

describe('the 2019 Metal Quote Table upload file', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
    });
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'user');
  });
  afterEach(async () => {
    await db.close();
  });

  const upload = () =>
    uploadPrices(
      tenant,
      createTestR2(),
      {
        fileName: 'metal-quote-table-2019.csv',
        contentType: 'text/csv',
        bytes: new TextEncoder().encode(FILE).buffer as ArrayBuffer,
      },
      NOW
    );

  it('holds the workbook January nickel prices', () => {
    const january = LINES.filter((c) => c[0]!.startsWith('2019-01') && c[1] !== '');
    expect(january.map((c) => [c[0], c[1]])).toEqual(
      LME_NICKEL_JANUARY_2019.map(([d, v]) => [d, String(Number(v))])
    );
  });

  it('uploads whole, keeps the January prices typed by hand and gives the January average', async () => {
    for (const [date, value] of LME_NICKEL_JANUARY_2019.slice(0, 3)) {
      await addManualPrice(tenant, LME, { date, value }, NOW);
    }
    const report = await upload();
    expect(report).toMatchObject({
      kept: 3,
      conflicts: [],
      skipped: [],
      added: NICKEL_DAYS - 3 + COBALT_DAYS,
    });
    const avg = await db.first<{ usdPerT: string }>(
      `SELECT ROUND(AVG(value) * 1000, 2)::text AS "usdPerT" FROM prices
        WHERE metal_reference_id = $1 AND price_date BETWEEN '2019-01-01' AND '2019-01-31'`,
      [LME]
    );
    expect(avg?.usdPerT).toBe('11454.55');
  });
});
