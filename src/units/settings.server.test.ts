import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import {
  createSampleChain,
  json,
  sampleContract,
  setupApp,
  type Setup,
} from '../contracts/test-support';
import { WORKBOOK } from '../hedging/fixtures/quote-table';
import { hedgingLinesFor } from '../hedging/hedging.server';
import { syncHedgingLines } from '../hedging/contract-sync.server';
import { COBALT_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import { getProvenance } from '../provenance/provenance.server';
import { call, seedOrgWithUser, signedInCookie } from '../test/context';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import { amount, DEFAULT_ROUNDING, roundTo, toDecimalString } from './decimal';
import { convertTextWith, defaultUnitSettings } from './units';
import {
  getConversionTable,
  getRoundingRules,
  getUnitSettings,
  listUnitChanges,
  listUnits,
  saveConversions,
  saveRounding,
} from './settings.server';
import type { Tenant } from '../tenancy/tenant';

interface UnitsBody {
  units: { code: string; name: string; factor: string; base: boolean }[];
  rounding: { valueDecimals: number; quantityDecimals: number; tie: string };
  changes: {
    action: string;
    userName: string | null;
    at: string;
    details: Record<string, unknown>;
  }[];
  isAdmin: boolean;
}

describe('editable units and rounding', () => {
  let s: Setup;
  let member: string;
  const send = (method: string, path: string, body?: unknown, cookie = s.cookie) =>
    call(s.t.app, s.t.env, method, `/api/units${path}`, { body, cookie });
  const get = async (cookie = s.cookie) =>
    json<UnitsBody>(await send('GET', '', undefined, cookie));
  const tenant = (): Tenant => ({
    db: s.t.db,
    organisationId: 'org_hedgile',
    organisationName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    userName: null,
    role: 'admin',
  });

  beforeEach(async () => {
    s = await setupApp();
    await seedOrgWithUser(s.t.db as TestDb, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u2',
      email: 'm@x.test',
      role: 'user',
    });
    member = await signedInCookie(s.t.env, 'u2', 'org_hedgile');
  });
  afterEach(async () => {
    await (s.t.db as TestDb).close();
  });

  it('AC1: an admin changes the lb factor and the quantity decimals; the converter and a new lot use them', async () => {
    const before = await getUnitSettings(tenant());
    expect(convertTextWith({ quantity: '100', from: 'lb', to: 'kg' }, before)).toBe('45.35924');

    expect(
      (await send('PUT', '/conversions', { units: [{ code: 'lb', factor: '2' }] })).status
    ).toBe(200);
    expect(
      (await send('PUT', '/rounding', { valueDecimals: 2, quantityDecimals: 2, tie: 'half_up' }))
        .status
    ).toBe(200);

    const after = await getUnitSettings(tenant());
    expect(after.table.lb).toBe('2');
    expect(after.rounding.quantityDecimals).toBe(2);
    expect(convertTextWith({ quantity: '100', from: 'lb', to: 'kg' }, after)).toBe('50.00');
    expect(convertTextWith({ quantity: '1.005', from: 'kg', to: 'kg' }, after)).toBe('1.01');

    // A new calculation: a lot entered in lb is converted with the saved factor and decimals.
    const chain = await createSampleChain(s);
    const res = await call(s.t.app, s.t.env, 'POST', '/api/lots', {
      cookie: s.cookie,
      body: {
        deliveryId: chain.deliveryId,
        nww: '100.01',
        unit: 'lb',
        h2oPct: '0',
        deliveryDate: '2019-03-06',
        storageLocationId: 'sloc_hedgile_hk_main',
        elements: [{ element: 'Ni', percentage: '40' }],
      },
    });
    expect(res.status).toBe(201);
    const lotId = (await json<{ id: string }>(res)).id;
    const lot = await s.t.db.first<{ nww: string }>(
      'SELECT trim_scale(nww_kg)::text AS nww FROM lots WHERE id = $1',
      [lotId]
    );
    expect(lot?.nww).toBe('50.01'); // 100.01 lb / 2 per kg = 50.005 -> 50.01 (2 decimals, half up)
  });

  it('AC2: kg is the base unit with factor 1 and cannot be edited or removed', async () => {
    const body = await get();
    const kg = body.units.find((u) => u.code === 'kg');
    expect(kg).toMatchObject({ factor: '1', base: true });
    expect(body.units.map((u) => u.code)).toEqual(['kg', 'lb', 'mt']);
    const res = await send('PUT', '/conversions', { units: [{ code: 'kg', factor: '2' }] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { issues: Record<string, string> }).issues.kg).toMatch(
      /base unit/
    );
    expect((await get()).units.find((u) => u.code === 'kg')?.factor).toBe('1');
    // Sending kg as 1 along with other factors is fine; there is no way to remove a unit.
    expect(
      (
        await send('PUT', '/conversions', {
          units: [
            { code: 'kg', factor: '1' },
            { code: 'mt', factor: '0.001' },
          ],
        })
      ).status
    ).toBe(200);
    expect((await send('DELETE', '/kg')).status).toBe(404);
  });

  it('AC3: a factor of 0, a negative factor or text is refused with a message', async () => {
    for (const [factor, message] of [
      ['0', 'The factor must be above 0'],
      ['0.000', 'The factor must be above 0'],
      ['-1', 'The factor must be above 0'],
      ['abc', 'Enter a number such as 1250.5'],
      ['1e3', 'Enter a number such as 1250.5'],
      ['', 'Enter a number such as 1250.5'],
    ] as const) {
      const res = await send('PUT', '/conversions', { units: [{ code: 'lb', factor }] });
      expect(res.status, factor).toBe(400);
      expect(((await res.json()) as { issues: Record<string, string> }).issues.lb).toBe(message);
    }
    const added = await send('POST', '', { code: 'st', name: 'Stone', factor: '0' });
    expect(added.status).toBe(400);
    expect((await get()).units.find((u) => u.code === 'lb')?.factor).toBe('2.20462262');
    const rounding = await send('PUT', '/rounding', {
      valueDecimals: 9,
      quantityDecimals: 5,
      tie: 'half_up',
    });
    expect(rounding.status).toBe(400);
  });

  it('AC4: an added unit is stored, listed and usable in conversions', async () => {
    expect((await send('POST', '', { code: 'ST', name: 'Stone', factor: '0.157473' })).status).toBe(
      201
    );
    const body = await get();
    expect(body.units.map((u) => u.code)).toEqual(['kg', 'lb', 'mt', 'st']);
    const settings = await getUnitSettings(tenant());
    expect(convertTextWith({ quantity: '1', from: 'st', to: 'kg' }, settings)).toBe('6.35029');
    // The same code twice is refused on the field.
    const again = await send('POST', '', { code: 'st', name: 'Stone', factor: '1' });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { issues: Record<string, string> }).issues.code).toMatch(
      /already exists/
    );
  });

  it('AC5: a member sees the values but the save API answers 403', async () => {
    const body = await get(member);
    expect(body.isAdmin).toBe(false);
    expect(body.units).toHaveLength(3);
    expect(
      (await send('PUT', '/conversions', { units: [{ code: 'lb', factor: '2' }] }, member)).status
    ).toBe(403);
    expect(
      (
        await send(
          'PUT',
          '/rounding',
          { valueDecimals: 2, quantityDecimals: 3, tie: 'half_up' },
          member
        )
      ).status
    ).toBe(403);
    expect(
      (await send('POST', '', { code: 'st', name: 'Stone', factor: '0.157473' }, member)).status
    ).toBe(403);
    expect((await getConversionTable(tenant())).lb).toBe('2.20462262');
  });

  it('AC6: each change is recorded with who, when, old and new value, and listed in Recent changes', async () => {
    await send('PUT', '/conversions', { units: [{ code: 'lb', factor: '2.2' }] });
    await send('PUT', '/rounding', { valueDecimals: 3, quantityDecimals: 5, tie: 'half_even' });
    await send('POST', '', { code: 'st', name: 'Stone', factor: '0.157473' });
    const { changes } = await get();
    expect(changes.map((c) => c.action).sort()).toEqual([
      'parameter.changed',
      'parameter.changed',
      'unit.added',
      'unit.factor_changed',
    ]);
    const factor = changes.find((c) => c.action === 'unit.factor_changed');
    expect(factor?.details).toMatchObject({
      code: 'lb',
      oldFactor: '2.20462262',
      newFactor: '2.2',
    });
    expect(factor?.at).toBeTruthy();
    const tie = changes.find((c) => c.details.newValue === 'half_even');
    expect(tie?.details).toMatchObject({ oldValue: 'half_up', newValue: 'half_even' });
    expect((await listUnitChanges(tenant())).length).toBe(4);
    const provenance = await getProvenance(tenant(), 'unit', 'lb', 'factor');
    expect(provenance?.latest).toMatchObject({ value: '2.2', trigger: 'manual', userId: 'u1' });
    // An unchanged factor is not a change.
    await send('PUT', '/conversions', { units: [{ code: 'lb', factor: '2.2' }] });
    expect((await get()).changes).toHaveLength(4);
  });

  it('AC8: with the defaults 49,888.97413 lb still converts to 22,629.25803 kg', async () => {
    const settings = await getUnitSettings(tenant());
    expect(settings.table).toEqual(defaultUnitSettings.table);
    expect(settings.rounding).toEqual(DEFAULT_ROUNDING);
    expect(convertTextWith({ quantity: '49888.97413', from: 'lb', to: 'kg' }, settings)).toBe(
      '22629.25803'
    );
    expect(await getRoundingRules(tenant())).toEqual({
      valueDecimals: 2,
      quantityDecimals: 5,
      tie: 'half_up',
    });
  });

  it('AC9: the demo reset restores the default factors and rounding rules', async () => {
    await send('PUT', '/conversions', { units: [{ code: 'lb', factor: '2' }] });
    await send('PUT', '/rounding', { valueDecimals: 4, quantityDecimals: 1, tie: 'half_down' });
    await send('POST', '', { code: 'st', name: 'Stone', factor: '0.157473' });
    expect((await get()).units).toHaveLength(4);
    await runSqlFile(s.t.db as TestDb, 'db/reset-demo.sql');
    const body = await get();
    expect(body.units).toEqual([
      { code: 'kg', name: 'Kilogram', factor: '1', base: true },
      { code: 'lb', name: 'Pound', factor: '2.20462262', base: false },
      { code: 'mt', name: 'Metric tonne', factor: '0.001', base: false },
    ]);
    expect(body.rounding).toEqual({ valueDecimals: 2, quantityDecimals: 5, tie: 'half_up' });
  });

  it('rounds ties by the chosen rule', () => {
    const r = (text: string, tie: 'half_up' | 'half_even' | 'half_down') =>
      toDecimalString(roundTo(amount(text), 0, tie), 0);
    expect([r('2.5', 'half_up'), r('3.5', 'half_up'), r('-2.5', 'half_up')]).toEqual([
      '3',
      '4',
      '-3',
    ]);
    expect([r('2.5', 'half_even'), r('3.5', 'half_even'), r('-2.5', 'half_even')]).toEqual([
      '2',
      '4',
      '-2',
    ]);
    expect([r('2.5', 'half_down'), r('3.5', 'half_down'), r('-2.5', 'half_down')]).toEqual([
      '2',
      '3',
      '-2',
    ]);
    expect(r('2.51', 'half_down')).toBe('3');
  });
});

describe('KNOWN hedging lines after a settings change', () => {
  let db: TestDb;
  let admin: Tenant;
  beforeEach(async () => {
    db = await createTestDb();
    admin = { ...(await hedgileWithQuoteTable(db)), role: 'admin' };
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC7: KNOWN hedging lines keep their figures after a rounding or factor change', async () => {
    const contractId = await createContract(
      admin,
      sampleContract({
        startDate: WORKBOOK.contractDate,
        endDate: '2019-12-31',
        deliveryDate: WORKBOOK.deliveryDate,
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1643518.51852',
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: COBALT_REF,
                payablePct: '46',
                qpRule: 'fixed_month',
                qpMonth: '2019-04',
              },
            ],
          },
        ],
      }),
      WORKBOOK.contractDate
    );
    const pricingLineId =
      (
        await db.first<{ id: string }>('SELECT id FROM pricing_lines WHERE contract_id = $1', [
          contractId,
        ])
      )?.id ?? '';
    const before = await hedgingLinesFor(admin, pricingLineId);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((l) => l.status === 'KNOWN')).toBe(true);

    await saveConversions(admin, { units: [{ code: 'lb', factor: '2' }] });
    await saveRounding(admin, { valueDecimals: 4, quantityDecimals: 1, tie: 'half_even' });
    await syncHedgingLines(admin, contractId);

    expect(await hedgingLinesFor(admin, pricingLineId)).toEqual(before);
    expect((await listUnits(admin)).find((u) => u.code === 'lb')?.factor).toBe('2');
  });
});
