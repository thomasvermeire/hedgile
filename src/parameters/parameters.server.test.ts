import { beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, type Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import {
  getParameter,
  getParameters,
  InvalidParameterError,
  parameterHistory,
  setParameter,
  setParameters,
  invoiceRecalcTolerance,
  threeWayMatchTolerance,
} from './parameters.server';

const KEY = 'three_way_match_tolerance_pct';

function tenant(db: TestDb, role: 'admin' | 'user', userId = 'u_h'): Tenant {
  return {
    db,
    organisationId: 'org_hedgile',
    organisationName: 'Hedgile',
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role,
  };
}

describe('organisation parameters', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_h',
      email: 'h@x.test',
      role: 'admin',
    });
    await db.execute("UPDATE users SET name = 'Hanna' WHERE id = 'u_h'");
  });

  it('defaults to 5% with no stored row', async () => {
    await db.execute('DELETE FROM organisation_parameters');
    const row = await db.first<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM organisation_parameters WHERE organisation_id = $1',
      ['org_hedgile']
    );
    expect(row?.n).toBe(0);
    expect(await threeWayMatchTolerance(tenant(db, 'user'))).toBe(5);
  });

  it('reads the stored value, which the migration seeds as 5', async () => {
    const seeded = await db.first<{ value: string }>(
      'SELECT value FROM organisation_parameters WHERE organisation_id = $1 AND key = $2',
      ['org_hedgile', KEY]
    );
    expect(seeded?.value).toBe('5');
    expect(await getParameter(tenant(db, 'user'), KEY)).toBe(5);
  });

  it('an admin changes it, and the history says who, when, old and new', async () => {
    const admin = tenant(db, 'admin');
    expect(await setParameter(admin, KEY, '7.5')).toBe(7.5);
    expect(await setParameter(admin, KEY, 3)).toBe(3);
    const history = await parameterHistory(tenant(db, 'user'), KEY);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      userId: 'u_h',
      userName: 'Hanna',
      userEmail: 'h@x.test',
      oldValue: 7.5,
      newValue: 3,
    });
    expect(history[1]).toMatchObject({ oldValue: 5, newValue: 7.5 });
    expect(history[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    const stored = await db.first<{ value: string; by: string }>(
      'SELECT value, updated_by AS by FROM organisation_parameters WHERE key = $1',
      [KEY]
    );
    expect(stored).toEqual({ value: '3', by: 'u_h' });
  });

  it('a user who is not an admin cannot change it', async () => {
    await expect(setParameter(tenant(db, 'user'), KEY, 9)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await threeWayMatchTolerance(tenant(db, 'user'))).toBe(5);
    expect(await parameterHistory(tenant(db, 'admin'), KEY)).toEqual([]);
  });

  it.each(['0', '-1', '100.01', '101', '1.234', 'abc', '', '5%', '1e1', NaN, null])(
    'refuses %j',
    async (bad) => {
      await expect(setParameter(tenant(db, 'admin'), KEY, bad)).rejects.toBeInstanceOf(
        InvalidParameterError
      );
      expect(await threeWayMatchTolerance(tenant(db, 'admin'))).toBe(5);
      expect(await parameterHistory(tenant(db, 'admin'), KEY)).toEqual([]);
    }
  );

  it.each([
    ['0.01', 0.01],
    ['100', 100],
    [' 12.5 ', 12.5],
  ])('accepts %j', async (input, expected) => {
    expect(await setParameter(tenant(db, 'admin'), KEY, input)).toBe(expected);
  });

  it('is read fresh at each call, never cached', async () => {
    const reader = tenant(db, 'user');
    expect(await threeWayMatchTolerance(reader)).toBe(5);
    await setParameter(tenant(db, 'admin'), KEY, 2);
    expect(await threeWayMatchTolerance(reader)).toBe(2);
    await db.execute('UPDATE organisation_parameters SET value = $1 WHERE key = $2', ['11', KEY]);
    expect(await threeWayMatchTolerance(reader)).toBe(11);
  });

  it('getParameters reads several values in one call, stored values and defaults alike', async () => {
    await setParameter(tenant(db, 'admin'), KEY, 3);
    const reader = tenant(db, 'user');
    const values = await getParameters(reader, [
      KEY,
      'invoice_recalc_amount_tolerance',
      'invoice_recalc_quantity_tolerance_pct',
    ] as const);
    expect(values[KEY]).toBe(3);
    expect(values.invoice_recalc_amount_tolerance).toBe(
      await getParameter(reader, 'invoice_recalc_amount_tolerance')
    );
    expect(values.invoice_recalc_quantity_tolerance_pct).toBe(
      await getParameter(reader, 'invoice_recalc_quantity_tolerance_pct')
    );
    expect(await getParameters(reader, [])).toEqual({});
  });
});

describe('setParameters (several values, one batch)', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_h',
      email: 'u_h@x.test',
      role: 'admin',
    });
  });

  it('AC5: writes every value with its own parameter.changed audit row', async () => {
    const admin = tenant(db, 'admin');
    await setParameters(admin, { [KEY]: '6', receipt_deviation_threshold_pct: 12 });
    expect(await getParameter(admin, KEY)).toBe(6);
    expect(await getParameter(admin, 'receipt_deviation_threshold_pct')).toBe(12);
    expect(await parameterHistory(admin, KEY)).toHaveLength(1);
    expect(await parameterHistory(admin, 'receipt_deviation_threshold_pct')).toHaveLength(1);
  });

  it('AC5: one invalid value writes nothing and names the key; a member is refused', async () => {
    const admin = tenant(db, 'admin');
    await expect(
      setParameters(admin, { [KEY]: '6', price_outlier_threshold_pct: 0 })
    ).rejects.toMatchObject({ issues: { price_outlier_threshold_pct: expect.any(String) } });
    expect(await getParameter(admin, KEY)).toBe(5);
    expect(await parameterHistory(admin, KEY)).toHaveLength(0);
    await expect(setParameters(tenant(db, 'user'), { [KEY]: 6 })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });

  it('AC2 the invoice recalculation tolerances default to 0.01 (amounts) and 0.001 % (quantities); only an admin changes them, audited with old and new value', async () => {
    expect(await invoiceRecalcTolerance(tenant(db, 'user'))).toEqual({
      amount: '0.01',
      quantityPct: '0.001',
    });
    await expect(
      setParameter(tenant(db, 'user'), 'invoice_recalc_amount_tolerance', '0.05')
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      setParameter(tenant(db, 'admin'), 'invoice_recalc_quantity_tolerance_pct', '-1')
    ).rejects.toBeInstanceOf(InvalidParameterError);
    await setParameters(tenant(db, 'admin'), {
      invoice_recalc_amount_tolerance: '0.05',
      invoice_recalc_quantity_tolerance_pct: 0.002,
    });
    expect(await invoiceRecalcTolerance(tenant(db, 'user'))).toEqual({
      amount: '0.05',
      quantityPct: '0.002',
    });
    const history = await parameterHistory(tenant(db, 'user'), 'invoice_recalc_amount_tolerance');
    expect(history[0]).toMatchObject({ oldValue: '0.01', newValue: '0.05', userId: 'u_h' });
  });
});
