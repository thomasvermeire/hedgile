import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { partnerAddress } from './partners';
import {
  createPartner,
  getPartner,
  listPartners,
  partnerInput,
  pickPartner,
  updatePartner,
} from './partners.server';

describe('vendors and customers', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await db.exec(
      `INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'test', 'u1', 'a@x.test');
       INSERT INTO organisations (id, slug, name) VALUES ('org_other', 'other', 'Other');`
    );
    await runSqlFile(db, 'db/reset-demo.sql');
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

  it('AC1 both partners exist as cards and can be picked on contracts', async () => {
    const vendors = await listPartners(tenant, { role: 'vendor' });
    const customers = await listPartners(tenant, { role: 'customer' });
    expect(vendors).toHaveLength(1);
    expect(customers).toHaveLength(1);
    const [vendor] = vendors;
    const [customer] = customers;
    expect(vendor).toMatchObject({ number: 'V000001', name: 'Glencore International AG' });
    expect(partnerAddress(vendor!)).toBe('Baarermattstrasse 3, 6340 Baar, CH');
    expect(customer).toMatchObject({
      number: 'C000001',
      name: 'Traxys Far East Limited',
      contactPerson: 'Nicholas Nickelby',
    });
    expect(partnerAddress(customer!)).toBe(
      '15th Floor, Centre Point, 181-185 Gloucester Road, Wan Chai, HK'
    );
    // A contract picks by stable id, and only a partner of the right role.
    expect((await pickPartner(tenant, vendor!.id, 'vendor'))?.number).toBe('V000001');
    expect((await pickPartner(tenant, customer!.id, 'customer'))?.number).toBe('C000001');
    expect(await pickPartner(tenant, vendor!.id, 'customer')).toBeNull();
    expect(await pickPartner(tenant, 'bp_nope', 'vendor')).toBeNull();
    expect(await listPartners(tenant)).toHaveLength(2);
  });

  it('AC1 numbers new partners per role and records audit entries', async () => {
    const id = await createPartner(tenant, 'vendor', partnerInput.parse({ name: 'Vale SA' }));
    expect((await getPartner(tenant, id))?.number).toBe('V000002');
    const cid = await createPartner(tenant, 'customer', partnerInput.parse({ name: 'Umicore' }));
    expect((await getPartner(tenant, cid))?.number).toBe('C000002');
    expect(
      await updatePartner(tenant, id, partnerInput.parse({ name: 'Vale S.A.', country: 'br' }))
    ).toBe(true);
    expect(await getPartner(tenant, id)).toMatchObject({
      name: 'Vale S.A.',
      country: 'BR',
      number: 'V000002',
      role: 'vendor',
    });
    const audit = await db.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE object_type = 'business_partner' ORDER BY seq"
    );
    expect(audit.map((a) => a.action)).toEqual([
      'vendor.created',
      'customer.created',
      'vendor.updated',
    ]);
  });

  it('AC1 refuses a partner without a name, a bad country and a bad email', () => {
    expect(partnerInput.safeParse({ name: ' ' }).success).toBe(false);
    expect(partnerInput.safeParse({ name: 'X', country: 'CHE' }).success).toBe(false);
    expect(partnerInput.safeParse({ name: 'X', contactEmail: 'nope' }).success).toBe(false);
  });
});
