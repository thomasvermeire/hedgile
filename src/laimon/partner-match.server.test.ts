import { beforeEach, describe, expect, it } from 'vitest';
import { partnerInput } from '../partners/partners';
import { createPartner, listPartners } from '../partners/partners.server';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import { confirmPartnerProposal, matchPartner, nameScore } from './partner-match.server';

describe('Laimon partner matching', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    await db.exec(
      `INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'test', 'u1', 'a@x.test');`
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

  it('AC1 Glencore International AG is matched to V000001', async () => {
    for (const name of ['Glencore International AG', 'GLENCORE INTERNATIONAL A.G.', 'Glencore']) {
      const match = await matchPartner(tenant, 'vendor', { name });
      expect(match.status).toBe('matched');
      if (match.status === 'matched') expect(match.partner.number).toBe('V000001');
    }
  });

  it('AC2 Traxys is matched to C000001', async () => {
    for (const name of ['Traxys', 'Traxys Far East Limited', 'traxys far east ltd']) {
      const match = await matchPartner(tenant, 'customer', { name });
      expect(match.status).toBe('matched');
      if (match.status === 'matched') expect(match.partner.number).toBe('C000001');
    }
    // the role matters: Traxys is not a vendor
    expect((await matchPartner(tenant, 'vendor', { name: 'Traxys' })).status).toBe('proposed');
  });

  it('AC3 an unknown partner is proposed with name and address, and nothing is created without confirmation', async () => {
    const before = await listPartners(tenant);
    const match = await matchPartner(tenant, 'vendor', {
      name: 'Rival Metals GmbH',
      address: 'Hafenstr. 1, 20457 Hamburg',
      country: 'de',
    });
    expect(match).toMatchObject({
      status: 'proposed',
      role: 'vendor',
      proposal: {
        name: 'Rival Metals GmbH',
        addressLine1: 'Hafenstr. 1, 20457 Hamburg',
        country: 'DE',
      },
    });
    expect(await listPartners(tenant)).toEqual(before);

    if (match.status !== 'proposed') throw new Error('expected a proposal');
    const id = await confirmPartnerProposal(tenant, 'vendor', match.proposal);
    const after = await listPartners(tenant, { role: 'vendor' });
    expect(after.find((p) => p.id === id)).toMatchObject({
      number: 'V000002',
      name: 'Rival Metals GmbH',
    });
  });

  it('AC3 an invalid country is left out of the proposal instead of failing', async () => {
    const match = await matchPartner(tenant, 'customer', {
      name: 'New Buyer',
      country: 'Switzerland',
    });
    expect(match).toMatchObject({ status: 'proposed', proposal: { country: null } });
  });

  it('does not link when two partners fit equally', async () => {
    await createPartner(tenant, 'vendor', partnerInput.parse({ name: 'Glencore Trading AG' }));
    const match = await matchPartner(tenant, 'vendor', { name: 'Glencore' });
    expect(match.status).toBe('ambiguous');
    expect(
      (await matchPartner(tenant, 'vendor', { name: 'Glencore International AG' })).status
    ).toBe('matched');
  });

  it('scores only whole words, never substrings', () => {
    expect(nameScore('Glen', 'Glencore International AG')).toBe(0);
    expect(nameScore('', 'Glencore')).toBe(0);
    expect(nameScore('AG', 'Glencore AG')).toBe(0);
  });
});
