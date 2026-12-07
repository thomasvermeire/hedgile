import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import {
  createMaterial,
  DuplicateCodeError,
  getMaterial,
  listMaterials,
  materialInput,
  updateMaterial,
} from './materials.server';

describe('materials', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await db.exec(
      `INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'test', 'u1', 'a@x.test');
       INSERT INTO organisations (id, slug, name) VALUES ('org_other', 'other', 'Other');`
    );
    tenant = {
      db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'user',
    };
  });

  it('creates, lists and updates a material, with an audit entry each', async () => {
    const input = materialInput.parse({ code: 'ni-cath', name: 'Nickel cathode', metal: 'Nickel' });
    expect(input.code).toBe('NI-CATH');
    const id = await createMaterial(tenant, input);
    expect(await listMaterials(tenant)).toEqual([
      { id, code: 'NI-CATH', name: 'Nickel cathode', metal: 'Nickel' },
    ]);
    expect(await updateMaterial(tenant, id, { ...input, name: 'Nickel cathodes' })).toBe(true);
    expect((await getMaterial(tenant, id))?.name).toBe('Nickel cathodes');
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_type = 'material' ORDER BY action"
    );
    expect(audit.map((a) => a.action)).toEqual(['material.created', 'material.updated']);
  });

  it('refuses a duplicate code in the same organisation, not in another', async () => {
    const input = materialInput.parse({ code: 'CU', name: 'Copper', metal: 'Copper' });
    await createMaterial(tenant, input);
    await expect(createMaterial(tenant, input)).rejects.toBeInstanceOf(DuplicateCodeError);
    await expect(
      createMaterial({ ...tenant, organisationId: 'org_other' }, input)
    ).resolves.toBeTruthy();
  });

  it('does not see or change another organisation’s material', async () => {
    const id = await createMaterial(
      { ...tenant, organisationId: 'org_other' },
      materialInput.parse({ code: 'ZN', name: 'Zinc', metal: 'Zinc' })
    );
    expect(await getMaterial(tenant, id)).toBeNull();
    expect(
      await updateMaterial(
        tenant,
        id,
        materialInput.parse({ code: 'ZN', name: 'X', metal: 'Zinc' })
      )
    ).toBe(false);
  });

  it('refuses an unknown metal', () => {
    expect(materialInput.safeParse({ code: 'X', name: 'X', metal: 'Unobtainium' }).success).toBe(
      false
    );
  });
});
