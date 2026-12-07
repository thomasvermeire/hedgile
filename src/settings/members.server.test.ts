import { beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, type Tenant } from '../tenancy/tenant';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, type TestDb } from '../test/db';
import {
  changeRole,
  getOrganisation,
  inviteInput,
  inviteMember,
  LastAdminError,
  listMembers,
  MemberExistsError,
  organisationInput,
  removeMember,
  updateOrganisation,
} from './members.server';

function tenant(db: TestDb, role: 'admin' | 'user', userId: string, orgId = 'org_hedgile'): Tenant {
  return {
    db,
    organisationId: orgId,
    organisationName: orgId,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role,
  };
}

describe('members', () => {
  let db: TestDb;
  let admin: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_a',
      email: 'a@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_b',
      email: 'b@x.test',
      role: 'user',
    });
    admin = tenant(db, 'admin', 'u_a');
  });

  async function auditActions(): Promise<string[]> {
    const rows = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_type = 'membership' ORDER BY created_at, id"
    );
    return rows.map((r) => r.action);
  }

  it('invites by email and role; the invitation shows as invited and is audited', async () => {
    const id = await inviteMember(
      admin,
      inviteInput.parse({ email: ' New@X.test ', role: 'user' })
    );
    const members = await listMembers(admin);
    expect(members.find((m) => m.id === id)).toMatchObject({
      email: 'new@x.test',
      role: 'user',
      invited: true,
      name: null,
    });
    expect(members.find((m) => m.email === 'a@x.test')?.invited).toBe(false);
    const row = await db.first<{ userId: string | null }>(
      'SELECT user_id AS "userId" FROM memberships WHERE id = $1',
      [id]
    );
    expect(row?.userId).toBeNull();
    expect(await auditActions()).toEqual(['membership.invited']);
  });

  it('refuses a second invitation or member with the same email', async () => {
    await expect(
      inviteMember(admin, inviteInput.parse({ email: 'B@x.test', role: 'admin' }))
    ).rejects.toBeInstanceOf(MemberExistsError);
    expect(inviteInput.safeParse({ email: 'nope', role: 'user' }).success).toBe(false);
    expect(inviteInput.safeParse({ email: 'c@x.test', role: 'owner' }).success).toBe(false);
  });

  it('is for admins only', async () => {
    const user = tenant(db, 'user', 'u_b');
    await expect(
      inviteMember(user, inviteInput.parse({ email: 'c@x.test', role: 'user' }))
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeRole(user, 'mem_u_a', 'user')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(removeMember(user, 'mem_u_b')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateOrganisation(user, organisationInput.parse({ name: 'X', baseCurrency: 'usd' }))
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await auditActions()).toEqual([]);
  });

  it('changes a role, and refuses to demote the last admin', async () => {
    expect(await changeRole(admin, 'mem_u_b', 'admin')).toBe(true);
    expect(await changeRole(admin, 'mem_u_a', 'user')).toBe(true);
    // u_b is now the only admin.
    await expect(changeRole(tenant(db, 'admin', 'u_b'), 'mem_u_b', 'user')).rejects.toBeInstanceOf(
      LastAdminError
    );
    expect(await changeRole(admin, 'mem_nope', 'user')).toBe(false);
    expect(await auditActions()).toEqual(['membership.role_changed', 'membership.role_changed']);
  });

  it('does not count an unclaimed admin invitation as an admin', async () => {
    await inviteMember(admin, inviteInput.parse({ email: 'c@x.test', role: 'admin' }));
    await expect(changeRole(admin, 'mem_u_a', 'user')).rejects.toBeInstanceOf(LastAdminError);
  });

  it('removes a member or an invitation, but never the last admin (not even yourself)', async () => {
    const invited = await inviteMember(
      admin,
      inviteInput.parse({ email: 'c@x.test', role: 'user' })
    );
    expect(await removeMember(admin, invited)).toBe(true);
    expect(await removeMember(admin, 'mem_u_b')).toBe(true);
    await expect(removeMember(admin, 'mem_u_a')).rejects.toBeInstanceOf(LastAdminError);
    expect(await removeMember(admin, 'mem_u_b')).toBe(false);
    expect((await listMembers(admin)).map((m) => m.email)).toEqual(['a@x.test']);
    expect(await auditActions()).toEqual([
      'membership.invited',
      'membership.invitation_withdrawn',
      'membership.removed',
    ]);
  });

  it('lets an admin remove themselves when another admin exists', async () => {
    await changeRole(admin, 'mem_u_b', 'admin');
    expect(await removeMember(admin, 'mem_u_a')).toBe(true);
  });

  it('updates the organisation name and base currency with an audit entry', async () => {
    await updateOrganisation(
      admin,
      organisationInput.parse({ name: ' Hedgile Ltd ', baseCurrency: 'eur' })
    );
    expect(await getOrganisation(admin)).toEqual({ name: 'Hedgile Ltd', baseCurrency: 'EUR' });
    expect(organisationInput.safeParse({ name: '', baseCurrency: 'EUR' }).success).toBe(false);
    expect(organisationInput.safeParse({ name: 'X', baseCurrency: 'EURO' }).success).toBe(false);
    const rows = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE action = 'organisation.updated'"
    );
    expect(rows).toHaveLength(1);
  });

  it('never touches another organisation', async () => {
    await seedOrgWithUser(db, {
      orgId: 'org_other',
      orgName: 'Other',
      userId: 'u_o',
      email: 'o@x.test',
      role: 'admin',
    });
    expect(await changeRole(admin, 'mem_u_o', 'user')).toBe(false);
    expect(await removeMember(admin, 'mem_u_o')).toBe(false);
    expect((await listMembers(admin)).map((m) => m.email)).not.toContain('o@x.test');
    expect(
      (await listMembers(tenant(db, 'admin', 'u_o', 'org_other'))).map((m) => m.email)
    ).toEqual(['o@x.test']);
  });
});
