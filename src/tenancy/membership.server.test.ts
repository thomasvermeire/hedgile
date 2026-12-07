import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../test/db';
import { findMembership, HEDGILE_ORG_ID, normaliseEmail } from './membership.server';

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  await db.execute(`INSERT INTO organisations (id, slug, name) VALUES ('org_b', 'b', 'Other')`);
  await db.execute(
    `INSERT INTO users (id, issuer, subject, email) VALUES ('u_ann', 'https://id.test', 's1', 'ann@x.test')`
  );
  await db.execute(
    `INSERT INTO memberships (id, organisation_id, user_id, email, role)
     VALUES ('m1', $1, 'u_ann', 'ann@x.test', 'user')`,
    [HEDGILE_ORG_ID]
  );
});

describe('normaliseEmail', () => {
  it('trims and lower-cases', () => {
    expect(normaliseEmail('  Ann@Hedgile.TEST ')).toBe('ann@hedgile.test');
  });
});

describe('organisation Hedgile', () => {
  it('is seeded', async () => {
    expect(
      (
        await db.first<{ name: string }>('SELECT name FROM organisations WHERE id = $1', [
          HEDGILE_ORG_ID,
        ])
      )?.name
    ).toBe('Hedgile');
  });
});

describe('findMembership', () => {
  it('returns the role and organisation name', async () => {
    expect(await findMembership(db, 'u_ann', HEDGILE_ORG_ID)).toEqual({
      organisationId: HEDGILE_ORG_ID,
      organisationName: 'Hedgile',
      role: 'user',
    });
  });

  it('is null for an organisation the user is not in, or an unknown user', async () => {
    expect(await findMembership(db, 'u_ann', 'org_b')).toBeNull();
    expect(await findMembership(db, 'u_nobody', HEDGILE_ORG_ID)).toBeNull();
  });

  it('does not treat an unclaimed invitation as a membership', async () => {
    await db.execute(
      `INSERT INTO memberships (id, organisation_id, user_id, email, role) VALUES ('m2', 'org_b', NULL, 'ann@x.test', 'admin')`
    );
    expect(await findMembership(db, 'u_ann', 'org_b')).toBeNull();
  });
});
