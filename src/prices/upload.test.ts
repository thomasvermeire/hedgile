import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readAttachment } from '../master-data/attachments.server';
import { getProvenance } from '../provenance/provenance.server';
import type { Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { getPricePage } from './prices.server';
import { tenantOf } from './test-support';
import { buildDownload, PriceFileError, uploadPrices } from './upload.server';

const NOW = new Date('2026-12-08T10:00:00Z');
const LME = 'ref_lme_ni_cash';
const MB = 'ref_mb_co_mbll';
const NI = 'LME Nickel Cash Settlement (USD/t)';
const CO = 'Metal Bulletin Low Grade Low (MBLL) (USD/lb)';

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

describe('upload and download of prices', () => {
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
    });
    tenant = tenantOf(db, 'org_hedgile', 'u1', 'user');
    bucket = createTestR2();
  });

  afterEach(async () => {
    await db.close();
  });

  const upload = (csv: string, referenceId: string | null = null, fileName = 'quotes.csv') =>
    uploadPrices(
      tenant,
      bucket,
      { fileName, contentType: 'text/csv', bytes: bytes(csv), referenceId },
      NOW
    );

  async function rejected(promise: Promise<unknown>): Promise<string> {
    const error = await promise.then(
      () => null,
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(PriceFileError);
    return (error as Error).message;
  }

  const count = async (ref: string) =>
    (
      await db.first<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM prices WHERE metal_reference_id = $1',
        [ref]
      )
    )?.n;

  it('AC1: downloads one reference, or every active reference in one file', async () => {
    const one = await buildDownload(tenant, LME);
    expect(one?.fileName).toBe('Metal Quote Table - LME Nickel Cash Settlement.csv');
    const [oneHeader, firstRow] = (one?.text ?? '').split('\r\n');
    expect(oneHeader).toBe(`Date,${NI}`);
    expect(firstRow).toMatch(/^2018-11-01,\d+\.\d\d$/);

    const all = await buildDownload(tenant, null);
    expect(all?.fileName).toBe('Metal Quote Table.csv');
    const lines = (all?.text ?? '').split('\r\n');
    expect(lines[0]).toBe(`Date,${CO},${NI}`);
    // 2018-11-01 is a Thursday: LME publishes, MB (Wednesday and Friday) does not.
    expect(lines[1]).toMatch(/^2018-11-01,,\d+\.\d\d$/);
    expect(lines[2]).toMatch(/^2018-11-02,\d+\.\d{4},\d+\.\d\d$/);
    expect(await buildDownload(tenant, 'nope')).toBeNull();
  });

  it('AC1: what is downloaded uploads again, per reference and for all references in one file', async () => {
    const all = (await buildDownload(tenant, null))?.text ?? '';
    const before = await db.query<{
      metal_reference_id: string;
      price_date: string;
      value: string;
    }>('SELECT metal_reference_id, price_date, value::text FROM prices ORDER BY 1, 2');
    await db.execute('DELETE FROM prices');
    const report = await upload(all);
    expect(report?.skipped).toEqual([]);
    expect(report?.added).toBe(before.length);
    const after = await db.query<{ metal_reference_id: string; price_date: string; value: string }>(
      'SELECT metal_reference_id, price_date, value::text FROM prices ORDER BY 1, 2'
    );
    // Same dates; nickel (USD/t, 2 decimals) comes back exactly. Cobalt is shown in USD/lb with 4
    // decimals, so its USD/kg figures from the Excel table come back rounded at that precision.
    expect(after.map((r) => [r.metal_reference_id, r.price_date])).toEqual(
      before.map((r) => [r.metal_reference_id, r.price_date])
    );
    expect(after.filter((r) => r.metal_reference_id === LME)).toEqual(
      before.filter((r) => r.metal_reference_id === LME)
    );
    // The file is stable: downloading again gives the very same file.
    expect((await buildDownload(tenant, null))?.text).toBe(all);

    // One reference: only its own column is read, the other is reported as left out.
    await db.execute('DELETE FROM prices');
    const one = await upload(all, LME);
    expect(one?.addedByReference).toEqual([
      { referenceId: LME, name: 'LME Nickel Cash Settlement', count: 41 },
    ]);
    expect(one?.ignoredColumns).toEqual([
      { header: CO, reason: expect.stringContaining('Not the reference of this page') },
    ]);
    expect(await count(MB)).toBe(0);
  });

  it('AC1: an upload stores the file, links it to its prices and records provenance with the file and line', async () => {
    const csv = `Date,${NI}\r\n2019-01-02,11500.50\r\n`;
    const report = await upload(csv, LME, 'January.csv');
    expect(report?.attachmentId).toMatch(/^att_/);
    const price = await db.first<{
      id: string;
      attachment_id: string;
      file_name: string;
      source_type: string;
    }>(
      "SELECT id, attachment_id, file_name, source_type FROM prices WHERE price_date = '2019-01-02'"
    );
    expect(price).toMatchObject({
      attachment_id: report?.attachmentId,
      file_name: 'January.csv',
      source_type: 'upload',
    });
    const stored = await readAttachment(
      tenant,
      bucket as unknown as R2Bucket,
      report?.attachmentId as string
    );
    expect(stored?.attachment).toMatchObject({ filename: 'January.csv', contentType: 'text/csv' });
    expect(await new Response(stored?.body).text()).toBe(csv);

    const why = await getProvenance(tenant, 'price', price?.id as string, 'value');
    expect(why?.latest).toMatchObject({
      trigger: 'market',
      mode: 'manual',
      value: '11500.50 USD/t',
      formula: 'uploaded price',
      inputs: [{ name: 'uploaded price', value: '11500.50', source: 'January.csv, line 2' }],
    });
    const page = await getPricePage(tenant, LME, NOW);
    expect(page?.source).toMatchObject({
      type: 'upload',
      fileName: 'January.csv',
      attachmentId: report?.attachmentId,
    });
    expect(
      await db.first("SELECT details FROM audit_log WHERE action = 'prices.uploaded'")
    ).toMatchObject({ details: { fileName: 'January.csv', added: 1, skipped: 0 } });
  });

  it('AC2: refuses dates outside the calendar and lists what it skipped, with line and reason', async () => {
    const csv = [
      `Date,${NI},${CO}`,
      '2019-01-02,11500.50,14.1250', // Wednesday: both publish
      '2019-01-01,11400,', // New Year: LME holiday
      '2019-01-03,11600,14.3', // Thursday: MB does not publish
      '2019-01-05,11700,', // Saturday
      '2019-01-04,11650,14.2000', // Friday: both
      '',
    ].join('\n');
    const report = await upload(csv);
    expect(report?.added).toBe(5);
    expect(report?.skipped).toEqual([
      {
        reference: 'LME Nickel Cash Settlement',
        date: '2019-01-01',
        line: 3,
        reason: 'Outside the publication calendar',
      },
      {
        reference: 'Metal Bulletin Low Grade Low (MBLL)',
        date: '2019-01-03',
        line: 4,
        reason: 'Outside the publication calendar',
      },
      {
        reference: 'LME Nickel Cash Settlement',
        date: '2019-01-05',
        line: 5,
        reason: 'Outside the publication calendar',
      },
    ]);
    expect(
      (
        await db.query<{ price_date: string }>(
          "SELECT price_date FROM prices WHERE price_date >= '2019-01-01' ORDER BY 1"
        )
      ).map((r) => r.price_date)
    ).toEqual(['2019-01-02', '2019-01-02', '2019-01-03', '2019-01-04', '2019-01-04']);
    // 2019-01-03 is there once: the LME price. MB has none for it.
    expect(
      await db.first(
        "SELECT 1 FROM prices WHERE price_date = '2019-01-03' AND metal_reference_id = $1",
        [MB]
      )
    ).toBeNull();
  });

  it('AC2: also lists dates that are not dates, prices that are not prices, repeated and future dates', async () => {
    const csv = [
      `Date,${NI}`,
      'January,11500',
      '2019-01-02,abc',
      '2019-01-02,0',
      '2019-01-02,11500.555',
      '2019-01-02,11500.50',
      '2019-01-02,11999',
      '2026-12-09,11500',
      '',
    ].join('\n');
    const report = await upload(csv, LME);
    expect(report?.added).toBe(1);
    expect(report?.skipped.map((s) => [s.line, s.reason.split(':')[0]])).toEqual([
      [2, 'Not a valid date'],
      [3, 'Not a valid price'],
      [4, 'Not a valid price'],
      [5, 'More than 2 decimals'],
      [7, 'Date repeated in the file'],
      [8, 'In the future'],
    ]);
  });

  it('AC2: refuses a file without a column for the reference, and one that is not a price file', async () => {
    expect(await rejected(upload(`Date,Copper (USD/t)\n2019-01-02,5000\n`))).toContain(
      'No column of the file matches'
    );
    expect(await rejected(upload(`Date,${CO}\n2019-01-02,14\n`, LME))).toContain(
      'no column for LME Nickel'
    );
    expect(await rejected(upload('hello'))).toContain('headed Date');
    expect(await rejected(upload('x'.repeat(2 * 1024 * 1024 + 1)))).toContain('larger than');
    expect(await upload(`Date,${NI}\n2019-01-02,1\n`, 'nope')).toBeNull();
    expect(bucket.keys()).toEqual([]); // nothing was stored
  });

  it('AC2: a column with another unit than the reference is left out, not misread', async () => {
    const report = await upload(
      `Date,LME Nickel Cash Settlement (USD/lb),${CO}\n2019-01-02,5,14.1250\n`
    );
    expect(report?.added).toBe(1);
    expect(report?.ignoredColumns).toEqual([
      {
        header: 'LME Nickel Cash Settlement (USD/lb)',
        reason: "Unit USD/LB differs from the reference's USD/t",
      },
    ]);
  });

  it('AC2: a file that adds nothing stores nothing but still reports what it skipped', async () => {
    const report = await upload(`Date,${NI}\n2019-01-05,11500\n`, LME);
    expect(report).toMatchObject({ added: 0, attachmentId: null });
    expect(report?.skipped).toHaveLength(1);
    expect(bucket.keys()).toEqual([]);
  });

  it('AC4: prices are stored in USD/kg and shown in the unit of the reference', async () => {
    await upload(`Date,${NI},${CO}\n2019-01-02,11454.55,14.1250\n`);
    const stored = await db.query<{ ref: string; kg: string }>(
      "SELECT metal_reference_id AS ref, value::text AS kg FROM prices WHERE price_date = '2019-01-02' ORDER BY 1"
    );
    expect(stored).toEqual([
      { ref: LME, kg: '11.454550000000' }, // USD/t divided by 1000
      { ref: MB, kg: '31.140294507500' }, // USD/lb times 2.20462262 lb per kg
    ]);
    const ni = await getPricePage(tenant, LME, NOW);
    const co = await getPricePage(tenant, MB, NOW);
    expect([ni?.unitLabel, ni?.prices[0]?.value, ni?.prices[0]?.valueKg]).toEqual([
      'USD/t',
      '11454.55',
      '11.454550000000',
    ]);
    expect([co?.unitLabel, co?.prices[0]?.value]).toEqual(['USD/lb', '14.1250']);
    const down = (await buildDownload(tenant, null))?.text ?? '';
    expect(down).toContain('2019-01-02,14.1250,11454.55');
  });
});
