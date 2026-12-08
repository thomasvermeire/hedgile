import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hedgileWithQuoteTable } from '../hedging/test-support';
import { getProvenance } from '../provenance/provenance.server';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { AUDITOR_NOTICE } from './strategic';
import {
  bookBuild,
  getBuild,
  listBuilds,
  previewBuild,
  strategicBuildUp,
  updateBuildMemo,
} from './build.server';
import { listEligibleLots, StrategicInputError } from './eligible.server';
import { COMPANY, makeLot } from './test-support';

describe('strategic inventory build-up', () => {
  let db: TestDb;
  let tenant: Tenant;
  let lotIds: string[];

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    await makeLot(tenant, { deliveryDate: '2018-11-05', nickelOnly: true });
    await makeLot(tenant, { deliveryDate: '2018-12-05', nickelOnly: true });
    await makeLot(tenant, { deliveryDate: '2019-01-07', nickelOnly: true, nww: '100000' });
    lotIds = (await listEligibleLots(tenant, COMPANY, 'Nickel')).map((l) => l.lotId);
  });
  afterEach(async () => {
    await db.close();
  });

  const selection = (ids: string[]) => ({ companyId: COMPANY, metal: 'Nickel', lotIds: ids });

  it('AC1: the preview shows the total volume (kg metal) and the value before anything is booked', async () => {
    const [cheapest, second] = await listEligibleLots(tenant, COMPANY, 'Nickel');
    const preview = await previewBuild(tenant, selection(lotIds.slice(0, 2)));
    expect(preview.lots.map((l) => l.lotId)).toEqual([cheapest?.lotId, second?.lotId]);
    expect(preview.totalKg).toBe('129600.00000');
    const expected =
      Number(cheapest?.unitPrice) * Number(cheapest?.metalKg) +
      Number(second?.unitPrice) * Number(second?.metalKg);
    expect(Number(preview.totalValueUsd)).toBeCloseTo(expected, 1);
    expect(Number(preview.averagePrice)).toBeCloseTo(expected / 129600, 4);
    // nothing is booked by looking
    expect(await listBuilds(tenant)).toEqual([]);
    expect(
      await strategicBuildUp(tenant, { companyId: null, metal: 'Nickel', asOf: '2030-01-01' })
    ).toBeUndefined();
  });

  it('AC1: a lot that is not eligible, or no lot at all, cannot be previewed', async () => {
    await expect(previewBuild(tenant, selection(['lot_nope']))).rejects.toBeInstanceOf(
      StrategicInputError
    );
    await expect(previewBuild(tenant, selection([]))).rejects.toThrow();
  });

  it('AC2: the notice says the auditor must approve, and booking without acknowledging it is refused', async () => {
    const preview = await previewBuild(tenant, selection(lotIds.slice(0, 1)));
    expect(preview.requiresAuditorApproval).toBe(true);
    expect(preview.auditorNotice).toBe(AUDITOR_NOTICE);
    expect(preview.auditorNotice).toMatch(/auditor must approve/i);

    await expect(bookBuild(tenant, selection(lotIds.slice(0, 1)), '2019-01-31')).rejects.toThrow(
      /auditor/i
    );
    await expect(
      bookBuild(
        tenant,
        { ...selection(lotIds.slice(0, 1)), auditorNoticeAcknowledged: false },
        '2019-01-31'
      )
    ).rejects.toThrow(/auditor/i);
    expect(await listBuilds(tenant)).toEqual([]);
  });

  it('AC3: confirming books the movement with its posting date, provenance and audit trail', async () => {
    const preview = await previewBuild(tenant, selection(lotIds.slice(0, 2)));
    const id = await bookBuild(
      tenant,
      { ...selection(lotIds.slice(0, 2)), auditorNoticeAcknowledged: true },
      '2019-01-31'
    );
    const build = await getBuild(tenant, id);
    expect(build).toMatchObject({
      number: 'SB000001',
      companyId: COMPANY,
      metal: 'Nickel',
      totalKg: preview.totalKg,
      totalValueUsd: preview.totalValueUsd,
      postingDate: '2019-01-31',
      auditorNoticeAcknowledged: true,
    });
    expect(build?.systemDate).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(build?.lots.map((l) => l.lotId)).toEqual(lotIds.slice(0, 2));

    // provenance of both figures, recorded in the same batch
    const kg = await getProvenance(tenant, 'strategic_build', id, 'totalKg');
    expect(kg?.latest).toMatchObject({ value: `${preview.totalKg} kg`, trigger: 'manual' });
    const value = await getProvenance(tenant, 'strategic_build', id, 'totalValue');
    expect(value?.latest.value).toBe(`${preview.totalValueUsd} USD`);

    // audit row
    const audit = await db.query<{
      action: string;
      details: { lotIds: string[]; postingDate: string };
    }>(
      "SELECT action, details FROM audit_log WHERE organisation_id = 'org_hedgile' AND object_id = $1",
      [id]
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('strategic_build.booked');
    expect(audit[0]?.details).toMatchObject({
      lotIds: lotIds.slice(0, 2),
      postingDate: '2019-01-31',
    });

    // the lots are strategic now: not listed again, and not bookable twice
    const left = await listEligibleLots(tenant, COMPANY, 'Nickel');
    expect(left.map((l) => l.lotId)).toEqual(lotIds.slice(2));
    await expect(
      bookBuild(
        tenant,
        { ...selection(lotIds.slice(0, 1)), auditorNoticeAcknowledged: true },
        '2019-01-31'
      )
    ).rejects.toBeInstanceOf(StrategicInputError);

    // the Metal Report input: posted on or before the date
    expect(
      await strategicBuildUp(tenant, { companyId: COMPANY, metal: 'nickel', asOf: '2019-01-31' })
    ).toEqual({
      kg: '129600.00000',
      valueUsd: preview.totalValueUsd,
    });
    expect(
      await strategicBuildUp(tenant, { companyId: COMPANY, metal: 'Nickel', asOf: '2019-01-30' })
    ).toBeUndefined();
  });

  it('AC3: the memo stored with the booking can be edited later (audited)', async () => {
    const id = await bookBuild(
      tenant,
      {
        ...selection(lotIds.slice(0, 1)),
        auditorNoticeAcknowledged: true,
        memo: 'Draft',
        memoSource: 'laimon',
      },
      '2019-01-31'
    );
    expect((await getBuild(tenant, id))?.memoSource).toBe('laimon');
    const edited = await updateBuildMemo(tenant, id, 'Our own wording');
    expect(edited).toMatchObject({ memo: 'Our own wording', memoSource: 'user' });
    const actions = await db.query<{ action: string }>(
      'SELECT action FROM audit_log WHERE object_id = $1 ORDER BY seq',
      [id]
    );
    expect(actions.map((a) => a.action)).toEqual([
      'strategic_build.booked',
      'strategic_build.memo_edited',
    ]);
    expect(await updateBuildMemo(tenant, 'sb_nope', 'x')).toBeNull();
  });
});
