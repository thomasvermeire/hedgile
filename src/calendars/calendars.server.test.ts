import { beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, type Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import {
  addHoliday,
  getCalendar,
  holidayInput,
  HolidayExistsError,
  listCalendars,
  removeHoliday,
  setWeekdays,
  weekdaysInput,
} from './calendars.server';
import { getProvenance } from '../provenance/provenance.server';
import { toggleWeekday } from './inputs';
import { listCalendarChanges } from './calendars.server';
import { countPublicationDays } from './publication-days';
import { countDays } from './count-days';
import { quoteDaysOf } from '../hedging/quotes.server';
import { planHedgingLines } from '../hedging/plan';

function tenant(db: TestDb, role: 'admin' | 'user'): Tenant {
  return {
    db,
    organisationId: 'org_hedgile',
    organisationName: 'Hedgile',
    userId: 'u_h',
    email: 'h@x.test',
    userName: null,
    role,
  };
}

const LME = 'ref_lme_ni_cash';
const MB = 'ref_mb_co_mbll';

describe('seeded calendars', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
    await db.execute(
      "INSERT INTO users (id, issuer, subject, email) VALUES ('u_h', 'test', 'u_h', 'h@x.test')"
    );
  });

  it('lists a calendar per active reference with weekdays and holidays', async () => {
    const calendars = await listCalendars(tenant(db, 'user'));
    const lme = calendars.find((c) => c.referenceId === LME);
    const mb = calendars.find((c) => c.referenceId === MB);
    expect(lme?.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(lme?.holidays).toHaveLength(8);
    expect(lme?.holidayList[0]).toEqual({ date: '2018-12-25', name: 'Christmas Day' });
    expect(mb?.weekdays).toEqual([3, 5]);
    expect(mb?.holidays).toEqual(['2018-12-26', '2019-04-19']);
  });

  it('gives the acceptance numbers from the seeded database', async () => {
    const t = tenant(db, 'user');
    const lme = await getCalendar(t, LME);
    const mb = await getCalendar(t, MB);
    expect(lme && countPublicationDays(lme, '2018-12-03', '2018-12-14')).toBe(10);
    expect(mb && countPublicationDays(mb, '2018-12-03', '2018-12-14')).toBe(4);
    expect(lme && countPublicationDays(lme, '2019-01-01', '2019-01-31')).toBe(22);
    expect(mb && countPublicationDays(mb, '2019-04-01', '2019-04-30')).toBe(7);
  });

  it('returns null for an unknown reference', async () => {
    expect(await getCalendar(tenant(db, 'user'), 'ref_nope')).toBeNull();
  });
});

describe('editing calendars', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
    await db.execute(
      "INSERT INTO users (id, issuer, subject, email) VALUES ('u_h', 'test', 'u_h', 'h@x.test')"
    );
  });

  it('an admin changes the weekdays, and it is audited', async () => {
    const admin = tenant(db, 'admin');
    expect(await setWeekdays(admin, MB, weekdaysInput.parse({ weekdays: ['5', '1', '1'] }))).toBe(
      true
    );
    const mb = await getCalendar(admin, MB);
    expect(mb?.weekdays).toEqual([1, 5]);
    expect(mb && countPublicationDays(mb, '2018-12-03', '2018-12-14')).toBe(4);
    const row = await db.first<{ details: unknown }>(
      "SELECT details FROM audit_log WHERE action = 'calendar.weekdays_changed'"
    );
    expect(row?.details).toEqual({ weekdays: [1, 5], oldWeekdays: [3, 5] });
  });

  it('an admin adds a holiday (name optional) and removes it, each audited', async () => {
    const admin = tenant(db, 'admin');
    await addHoliday(admin, LME, holidayInput.parse({ date: '2019-01-02', name: ' Bonus ' }));
    await addHoliday(admin, LME, holidayInput.parse({ date: '2019-01-03' }));
    let lme = await getCalendar(admin, LME);
    expect(lme?.holidayList.filter((h) => h.date.startsWith('2019-01-0'))).toEqual([
      { date: '2019-01-01', name: "New Year's Day" },
      { date: '2019-01-02', name: 'Bonus' },
      { date: '2019-01-03', name: null },
    ]);
    expect(lme && countPublicationDays(lme, '2019-01-01', '2019-01-31')).toBe(20);

    expect(await removeHoliday(admin, LME, '2019-01-02')).toBe(true);
    expect(await removeHoliday(admin, LME, '2019-01-02')).toBe(false);
    lme = await getCalendar(admin, LME);
    expect(lme?.holidays).not.toContain('2019-01-02');

    const rows = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE action LIKE 'calendar.holiday_%' ORDER BY seq"
    );
    expect(rows.map((r) => r.action)).toEqual([
      'calendar.holiday_added',
      'calendar.holiday_added',
      'calendar.holiday_removed',
    ]);
  });

  it('refuses a duplicate holiday', async () => {
    await expect(
      addHoliday(tenant(db, 'admin'), LME, holidayInput.parse({ date: '2019-01-01' }))
    ).rejects.toBeInstanceOf(HolidayExistsError);
  });

  it('creates a calendar for a reference that has none', async () => {
    const admin = tenant(db, 'admin');
    await db.execute(
      "INSERT INTO metal_references (id, organisation_id, metal, name, source) VALUES ('ref_new', 'org_hedgile', 'Zinc', 'LME Zinc', 'LME')"
    );
    expect((await getCalendar(admin, 'ref_new'))?.weekdays).toEqual([]);
    await addHoliday(admin, 'ref_new', holidayInput.parse({ date: '2019-12-25' }));
    await setWeekdays(admin, 'ref_new', weekdaysInput.parse({ weekdays: [1, 2] }));
    const calendar = await getCalendar(admin, 'ref_new');
    expect(calendar?.weekdays).toEqual([1, 2]);
    expect(calendar?.holidays).toEqual(['2019-12-25']);
  });

  it('only an admin can edit', async () => {
    const user = tenant(db, 'user');
    await expect(
      setWeekdays(user, MB, weekdaysInput.parse({ weekdays: [1] }))
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      addHoliday(user, MB, holidayInput.parse({ date: '2019-06-01' }))
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(removeHoliday(user, MB, '2019-04-19')).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getCalendar(user, MB))?.weekdays).toEqual([3, 5]);
    expect((await getCalendar(user, MB))?.holidays).toEqual(['2018-12-26', '2019-04-19']);
  });
});

describe('input validation', () => {
  it('weekdays must be 1 to 7 and at least one', () => {
    expect(weekdaysInput.safeParse({ weekdays: ['0'] }).success).toBe(false);
    expect(weekdaysInput.safeParse({ weekdays: ['8'] }).success).toBe(false);
    expect(weekdaysInput.safeParse({ weekdays: ['x'] }).success).toBe(false);
    expect(weekdaysInput.safeParse({ weekdays: [] }).success).toBe(false);
    expect(weekdaysInput.parse({ weekdays: ['7', '1'] }).weekdays).toEqual([1, 7]);
  });

  it('holiday dates must be real dates', () => {
    expect(holidayInput.safeParse({ date: '2019-02-30' }).success).toBe(false);
    expect(holidayInput.safeParse({ date: '' }).success).toBe(false);
    expect(holidayInput.safeParse({ date: '19-01-01' }).success).toBe(false);
    expect(holidayInput.parse({ date: '2020-02-29', name: '' }).name).toBeNull();
  });
});

describe('weekday toggles', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
    await db.execute(
      "INSERT INTO users (id, issuer, subject, email, name) VALUES ('u_h', 'test', 'u_h', 'h@x.test', 'Hannah')"
    );
  });

  it('AC2: toggleWeekday switches one day on or off', () => {
    expect(toggleWeekday([1, 2, 3, 4, 5], 6)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toggleWeekday([1, 2, 3, 4, 5], 5)).toEqual([1, 2, 3, 4]);
  });

  it('AC2: a toggle is saved with provenance and a change record with who, when, old and new value', async () => {
    const t = tenant(db, 'admin');
    await setWeekdays(t, LME, weekdaysInput.parse({ weekdays: toggleWeekday([1, 2, 3, 4, 5], 6) }));
    expect((await getCalendar(t, LME))?.weekdays).toEqual([1, 2, 3, 4, 5, 6]);
    const [change] = await listCalendarChanges(t);
    expect(change).toMatchObject({
      referenceId: LME,
      action: 'calendar.weekdays_changed',
      userName: 'Hannah',
      details: { oldWeekdays: [1, 2, 3, 4, 5], weekdays: [1, 2, 3, 4, 5, 6] },
    });
    expect(change?.at).toBeTruthy();
    const provenance = await getProvenance(t, 'metal_reference', LME, 'publication_days');
    expect(provenance?.latest).toMatchObject({
      value: 'Mon, Tue, Wed, Thu, Fri, Sat',
      trigger: 'manual',
      userId: 'u_h',
    });
  });

  it('AC2: a member cannot toggle a day', async () => {
    await expect(
      setWeekdays(tenant(db, 'user'), LME, weekdaysInput.parse({ weekdays: [1] }))
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Count publication days strip on the seeded calendars', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('AC2 the Price source list is every active reference, and each counts with its own calendar', async () => {
    const t = tenant(db, 'user');
    await db.execute(
      `INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, active)
       VALUES ('ref_old', 'org_hedgile', 'Nickel', 'mtl_ni', 'Old nickel', 'LME', 'upload', false)`
    );
    const calendars = await listCalendars(t);
    expect(calendars.map((c) => c.referenceId).sort()).toEqual([LME, MB]);
    const lme = calendars.find((c) => c.referenceId === LME);
    const mb = calendars.find((c) => c.referenceId === MB);
    // Christmas week: LME skips 25 and 26 Dec (weekdays), MBLL publishes Wed and Fri and skips 26 Dec.
    expect(lme && countDays(lme, '2018-12-24', '2018-12-28')).toMatchObject({
      days: 3,
      note: 'Mon–Fri · 2 holidays skipped',
    });
    expect(mb && countDays(mb, '2018-12-24', '2018-12-28')).toMatchObject({
      days: 1,
      note: 'Wed, Fri · 1 holiday skipped',
    });
  });

  it('AC3 03 Dec 2018 to 14 Dec 2018 gives 10 days for LME Nickel Cash Settlement and 4 for MBLL; January 2019 gives 22 for LME', async () => {
    const t = tenant(db, 'user');
    const lme = await getCalendar(t, LME);
    const mb = await getCalendar(t, MB);
    expect(lme?.referenceName).toBe('LME Nickel Cash Settlement');
    expect(lme && countDays(lme, '2018-12-03', '2018-12-14')).toMatchObject({ text: '10 days' });
    expect(mb && countDays(mb, '2018-12-03', '2018-12-14')).toMatchObject({ text: '4 days' });
    expect(lme && countDays(lme, '2019-01-01', '2019-01-31')).toMatchObject({ text: '22 days' });
  });

  it('AC6 the count equals the number of hedging lines the split plans for the same source and QP', async () => {
    const t = tenant(db, 'user');
    for (const [referenceId, month, start, end] of [
      [LME, '2019-01', '2019-01-01', '2019-01-31'],
      [MB, '2019-04', '2019-04-01', '2019-04-30'],
      [LME, '2018-12', '2018-12-01', '2018-12-31'],
      [MB, '2018-12', '2018-12-01', '2018-12-31'],
    ] as const) {
      const { days } = await quoteDaysOf(t, referenceId, { type: 'avg', month, start, end });
      const lines = planHedgingLines(
        '355000',
        days,
        days.map(() => ({ price: null, status: 'UNPRICED' as const, priceDate: null }))
      );
      const calendar = await getCalendar(t, referenceId);
      const counted = calendar && countDays(calendar, start, end);
      expect(counted?.ok && counted.days).toBe(lines.length);
    }
  });
});
