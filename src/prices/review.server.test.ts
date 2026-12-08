import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LaimonUnavailableError } from '../laimon/claude.server';
import { setParameter } from '../parameters/parameters.server';
import { getProvenance } from '../provenance/provenance.server';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { addManualPrice, getPricePage, PriceEntryError, priceOn } from './prices.server';
import { acceptPrice, correctPrice, explainFlaggedPrice, type Ask } from './review.server';
import { tenantOf } from './test-support';
import { uploadPrices } from './upload.server';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';

describe('Laimon flags price outliers', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb(); // organisation Hedgile: workbook prices 01/11/2018 to 31/12/2018
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      role: 'admin',
    });
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'admin');
    // the previous price: 11,100 USD/t on 31/12/2018 (the seed's own last price is replaced)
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

  const enter = (value: string, date = '2019-01-02') =>
    addManualPrice(tenant, LME, { date, value }, NOW);

  const reviewOf = async (id: string) =>
    (await getPricePage(tenant, LME, NOW))?.prices.find((p) => p.id === id)?.review ?? null;

  const asking = (answer: string, prompts: string[] = []): Ask => {
    return async (prompt) => {
      prompts.push(prompt);
      return answer;
    };
  };
  const laimonOff: Ask = async () => {
    throw new LaimonUnavailableError();
  };

  it('AC1: a price more than the threshold (10%) from the previous one is flagged, with the rule-based explanation', async () => {
    const id = (await enter('13000.00')) as string;
    const review = await reviewOf(id);
    expect(review).toMatchObject({
      status: 'flagged',
      previousDate: '2018-12-31',
      previousValue: '11100.00',
      deviationPct: '17.11712',
      thresholdPct: '10',
      explanationSource: 'rules',
    });
    expect(review?.explanation).toContain('13000.00 USD/t');
    expect(review?.explanation).toContain('+17.1%');
    const audit = await db.query<{ action: string }>(
      'SELECT action FROM audit_log WHERE object_id = $1 ORDER BY seq',
      [id]
    );
    expect(audit.map((a) => a.action).sort()).toEqual(['price.entered', 'price.flagged']);
  });

  it('AC1: a price within the threshold is not flagged (exactly at it passes)', async () => {
    const within = (await enter('12210.00')) as string; // +10.0% of 11,100
    expect(await reviewOf(within)).toBeNull();
    const down = (await enter('11000.00', '2019-01-03')) as string;
    expect(await reviewOf(down)).toBeNull();
  });

  it('AC1: the threshold is the organisation parameter, read when the price is entered', async () => {
    await setParameter(tenant, 'price_outlier_threshold_pct', 20);
    expect(await reviewOf((await enter('13000.00')) as string)).toBeNull();
    await setParameter(tenant, 'price_outlier_threshold_pct', 5);
    expect((await reviewOf((await enter('12000.00', '2019-01-03')) as string))?.status).toBe(
      'flagged'
    );
  });

  it('AC1: Laimon writes the explanation from the figures; the flag and the price do not change', async () => {
    const id = (await enter('13000.00')) as string;
    const prompts: string[] = [];
    const result = await explainFlaggedPrice(
      tenant,
      id,
      asking(
        'That is a jump of about 17% in two days; check the unit and the decimal point.',
        prompts
      )
    );
    expect(result).toEqual({
      explanation: 'That is a jump of about 17% in two days; check the unit and the decimal point.',
      source: 'laimon',
    });
    expect(prompts[0]).toContain('13000.00 USD/t');
    expect(prompts[0]).toContain('11100.00 USD/t on 2018-12-31');
    expect(prompts[0]).toContain('threshold 10%');
    expect(await reviewOf(id)).toMatchObject({
      status: 'flagged',
      explanationSource: 'laimon',
      explanation: result?.explanation,
    });
    const stored = await db.first<{ value: string }>(
      'SELECT value::text AS value FROM prices WHERE id = $1',
      [id]
    );
    expect(Number(stored?.value)).toBe(13);
  });

  it('AC1: without Laimon the rule-based text stands', async () => {
    const id = (await enter('13000.00')) as string;
    const before = (await reviewOf(id))?.explanation;
    expect(await explainFlaggedPrice(tenant, id, laimonOff)).toEqual({
      explanation: before,
      source: 'rules',
    });
    expect(await explainFlaggedPrice(tenant, id, asking('   '))).toMatchObject({ source: 'rules' });
    expect((await reviewOf(id))?.explanationSource).toBe('rules');
  });

  it('AC1: a flagged price is left out of valuation (priceOn) until it is accepted', async () => {
    const id = (await enter('13000.00')) as string;
    expect(await priceOn(tenant, LME, '2019-01-02')).toEqual({
      value: '11.100000000000',
      status: 'LAST_KNOWN',
      date: '2018-12-31',
    });
    // a flagged price is no baseline either: the next price is compared with the last trusted one
    const next = (await enter('13100.00', '2019-01-03')) as string;
    expect((await reviewOf(next))?.previousDate).toBe('2018-12-31');
    expect(await acceptPrice(tenant, id, NOW)).toBe(true);
    expect(await priceOn(tenant, LME, '2019-01-02')).toMatchObject({ status: 'KNOWN' });
  });

  it('AC1: the seeded and workbook prices are not flagged (only prices entered from now on are checked)', async () => {
    const reviewed = await db.query<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM prices WHERE review_status <> 'none'"
    );
    expect(reviewed[0]?.n).toBe(0);
    // the workbook's nickel quotes jump by 26% and more between two days: they stay as they are
    const nickel = await db.query<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM prices WHERE metal_reference_id = $1 AND review_status = 'none'",
      [LME]
    );
    expect(nickel[0]?.n).toBeGreaterThan(20);
  });

  it('AC1: an upload flags its outliers, comparing each price with the one before it in the file', async () => {
    const csv = [
      'Date,LME Nickel Cash Settlement (USD/t)',
      '2019-01-02,11200.00',
      '2019-01-03,14000.00',
      '2019-01-04,14100.00',
      '2019-01-07,11300.00',
      '',
    ].join('\n');
    const report = await uploadPrices(
      tenant,
      createTestR2(),
      {
        fileName: 'new.csv',
        contentType: 'text/csv',
        bytes: new TextEncoder().encode(csv).buffer as ArrayBuffer,
        referenceId: LME,
      },
      NOW
    );
    expect(report?.added).toBe(4);
    // 14,000 is +25% on 11,200; 14,100 is compared with 11,200 too (the flagged price is no baseline) and
    // is flagged as well; 11,300 is fine
    expect(report?.flagged.map((f) => f.date)).toEqual(['2019-01-03', '2019-01-04']);
    const page = await getPricePage(tenant, LME, NOW);
    expect(page?.prices.filter((p) => p.review?.status === 'flagged').map((p) => p.date)).toEqual([
      '2019-01-04',
      '2019-01-03',
    ]);
    expect(await priceOn(tenant, LME, '2019-01-04')).toMatchObject({
      status: 'LAST_KNOWN',
      date: '2019-01-02',
    });
  });

  it('AC2: a flagged price can be accepted: it counts, the review is audited', async () => {
    const id = (await enter('13000.00')) as string;
    expect(await acceptPrice(tenant, id, NOW)).toBe(true);
    expect(await reviewOf(id)).toMatchObject({ status: 'accepted' });
    expect(await priceOn(tenant, LME, '2019-01-02')).toMatchObject({
      value: '13.000000000000',
      status: 'KNOWN',
    });
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_id = $1 AND action = 'price.accepted'",
      [id]
    );
    expect(audit).toHaveLength(1);
    // accepted once: it is no longer flagged
    await expect(acceptPrice(tenant, id, NOW)).rejects.toBeInstanceOf(PriceEntryError);
  });

  it('AC2: a flagged price can be corrected: the new value counts, with provenance of what it replaced', async () => {
    const id = (await enter('130000.00')) as string; // a misplaced decimal point
    expect((await reviewOf(id))?.status).toBe('flagged');
    expect(await correctPrice(tenant, id, '11300.00', NOW)).toBe(true);
    expect(await reviewOf(id)).toMatchObject({ status: 'corrected' });
    expect(await priceOn(tenant, LME, '2019-01-02')).toMatchObject({
      value: '11.300000000000',
      status: 'KNOWN',
    });
    const provenance = await getProvenance(tenant, 'price', id, 'value');
    expect(provenance?.latest).toMatchObject({
      value: '11300.00 USD/t',
      formula: 'corrected price',
    });
    expect(provenance?.latest.inputs?.[0]).toMatchObject({
      name: 'flagged price',
      value: '130000.00 USD/t',
    });
    const audit = await db.query<{ details: { oldValue: string; newValue: string } }>(
      "SELECT details FROM audit_log WHERE object_id = $1 AND action = 'price.corrected'",
      [id]
    );
    expect(audit[0]?.details).toMatchObject({ oldValue: '130000.00', newValue: '11300.00' });
  });

  it('AC2: a correction must be a price, and not the flagged one; only a flagged price can be reviewed', async () => {
    const id = (await enter('13000.00')) as string;
    await expect(correctPrice(tenant, id, 'abc', NOW)).rejects.toMatchObject({ field: 'value' });
    await expect(correctPrice(tenant, id, '13000.0', NOW)).rejects.toMatchObject({
      field: 'value',
      message: expect.stringContaining('accept it') as string,
    });
    expect((await reviewOf(id))?.status).toBe('flagged');
    await expect(acceptPrice(tenant, 'prc_prev', NOW)).rejects.toBeInstanceOf(PriceEntryError);
    expect(await acceptPrice(tenant, 'prc_nope', NOW)).toBe(false);
    expect(await correctPrice(tenant, 'prc_nope', '1', NOW)).toBe(false);
    expect(await explainFlaggedPrice(tenant, 'prc_prev', asking('x'))).toBeNull();
  });
});
