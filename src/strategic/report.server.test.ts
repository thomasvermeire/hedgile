import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hedgileWithQuoteTable } from '../hedging/test-support';
import { getProvenance } from '../provenance/provenance.server';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { getMetalReports } from '../valuation/report.server';
import type { MetalReport } from '../valuation/report';
import { processRun, startRun } from '../valuation/runs.server';
import { bookBuild, previewBuild } from './build.server';
import { listEligibleLots } from './eligible.server';
import { COMPANY, makeLot } from './test-support';

const RUN_DATE = '2019-01-31';

describe('strategic inventory in the Metal Report', () => {
  let db: TestDb;
  let tenant: Tenant;
  let lotIds: string[];

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    lotIds = (await listEligibleLots(tenant, COMPANY, 'Nickel')).map((l) => l.lotId);
  });
  afterEach(async () => {
    await db.close();
  });

  async function nickelReport(runDate = RUN_DATE): Promise<{ report: MetalReport; runId: string }> {
    const run = await startRun(tenant, { runDate });
    await processRun(tenant, run.id);
    const report = (await getMetalReports(tenant, run.id))?.reports.find(
      (r) => r.metal === 'Nickel'
    );
    if (!report) throw new Error('no nickel report');
    return { report, runId: run.id };
  }
  const row = (r: MetalReport, key: string) => r.rows.find((x) => x.key === key);

  it('AC1: without a build-up the strategic rows are zero', async () => {
    const { report } = await nickelReport();
    for (const key of ['strategic.total', 'strategic.buildUp', 'ending.strategic']) {
      expect(row(report, key)).toMatchObject({ kg: '0.00000', valueUsd: '0.00' });
    }
    expect(row(report, 'ending.check')?.kg).toBe('0.00000');
  });

  it('AC1: the build-up row and the ending strategic inventory are updated, and the lots leave the hedged position', async () => {
    const before = (await nickelReport()).report;
    const preview = await previewBuild(tenant, {
      companyId: COMPANY,
      metal: 'Nickel',
      lotIds: lotIds.slice(0, 1),
    });
    await bookBuild(
      tenant,
      {
        companyId: COMPANY,
        metal: 'Nickel',
        lotIds: lotIds.slice(0, 1),
        auditorNoticeAcknowledged: true,
      },
      '2019-01-15'
    );
    const { report: after, runId } = await nickelReport();

    // the build-up row and the ending strategic inventory
    for (const key of ['strategic.buildUp', 'strategic.total', 'ending.strategic']) {
      expect(row(after, key)).toMatchObject({
        kg: preview.totalKg,
        valueUsd: preview.totalValueUsd,
      });
    }
    expect(row(after, 'start.strategic')?.kg).toBe('0.00000');
    // purchases are what they were; the lots leave the current (hedged) stock by exactly their kg
    expect(row(after, 'purchases.total')).toEqual(row(before, 'purchases.total'));
    const kg = (r: MetalReport, key: string) => Number(row(r, key)?.kg);
    expect(kg(after, 'ending.currentFixed')).toBeCloseTo(
      kg(before, 'ending.currentFixed') - Number(preview.totalKg),
      5
    );
    expect(kg(after, 'ending.total')).toBeCloseTo(
      kg(before, 'ending.total') - Number(preview.totalKg),
      5
    );
    // so the position left to hedge shrinks by the same volume, and the report still adds up
    expect(kg(before, 'longPhysical') - kg(after, 'longPhysical')).toBeCloseTo(
      Number(preview.totalKg),
      5
    );
    expect(row(after, 'ending.check')?.kg).toBe('0.00000');

    // the figure has its provenance: the run records where the build-up row comes from
    const provenance = await getProvenance(
      tenant,
      'valuation_run',
      runId,
      'Nickel.strategic.buildUp'
    );
    expect(provenance?.latest.value).toContain(`${preview.totalKg} kg`);
    expect(provenance?.latest.formula).toContain('strategic inventory build-ups');
  });

  it('AC1: a build-up posted after the run date is not in the report', async () => {
    await bookBuild(
      tenant,
      {
        companyId: COMPANY,
        metal: 'Nickel',
        lotIds: lotIds.slice(0, 1),
        auditorNoticeAcknowledged: true,
      },
      '2019-02-15'
    );
    const { report } = await nickelReport(RUN_DATE);
    expect(row(report, 'strategic.buildUp')?.kg).toBe('0.00000');
    const later = (await nickelReport('2019-02-28')).report;
    expect(Number(row(later, 'strategic.buildUp')?.kg)).toBeGreaterThan(0);
  });
});
