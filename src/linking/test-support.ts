/** Shared setup of the linking tests: Hedgile with the Glencore contract P118317 and one delivery. */
import { createContract, listContractItems } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { createCallOff, createDelivery, createLot } from '../deliveries/deliveries.server';
import { createInspectionLot } from '../quality/analysis.server';
import { seedOrgWithUser } from '../test/context';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';

export const POSTING = '2019-03-10';

export function tenantOf(
  db: TestDb,
  organisationId: string,
  organisationName: string,
  userId: string
): Tenant {
  return {
    db,
    organisationId,
    organisationName,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role: 'admin',
  };
}

export interface LinkingFixture {
  db: TestDb;
  tenant: Tenant;
  /** A second organisation, for isolation checks. */
  rival: Tenant;
  /** Contract PC000001: Glencore, their number P118317, their reference 54917731. */
  contractId: string;
  itemId: string;
  callOffId: string;
  deliveryId: string;
  deliveryNumber: string;
  lotId: string;
}

export async function linkingFixture(): Promise<LinkingFixture> {
  const db = await createTestDb();
  await seedOrgWithUser(db, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  await seedOrgWithUser(db, {
    orgId: 'org_rival',
    orgName: 'Rival',
    userId: 'u_r',
    email: 'r@x.test',
    role: 'admin',
  });
  await runSqlFile(db, 'db/reset-demo.sql');
  const tenant = tenantOf(db, 'org_hedgile', 'Hedgile', 'u1');
  const contractId = await createContract(
    tenant,
    sampleContract({ externalNumber: 'P118317', counterpartyReference: '54917731' }),
    POSTING
  );
  const itemId = (await listContractItems(tenant, contractId))[0]?.id ?? '';
  const callOffId = await createCallOff(
    tenant,
    { contractId, itemId, quantity: '2000', unit: 'mt', callOffDate: '2018-12-01' },
    POSTING
  );
  const deliveryId = await createDelivery(
    tenant,
    { callOffId, deliveryDate: '2018-12-13' },
    POSTING
  );
  const lotId = await createLot(
    tenant,
    {
      deliveryId,
      nww: '50000',
      h2oPct: '46',
      deliveryDate: '2018-12-13',
      elements: [{ element: 'Ni', percentage: '40' }],
    },
    POSTING
  );
  const delivery = await db.first<{ number: string }>(
    'SELECT number FROM deliveries WHERE id = $1',
    [deliveryId]
  );
  return {
    db,
    tenant,
    rival: tenantOf(db, 'org_rival', 'Rival', 'u_r'),
    contractId,
    itemId,
    callOffId,
    deliveryId,
    deliveryNumber: delivery?.number ?? '',
    lotId,
  };
}

/** A second open delivery of the same contract, with its own inspection lot numbered as given. */
export async function addSecondDelivery(
  f: LinkingFixture,
  inspectionNumber: string | null
): Promise<string> {
  const deliveryId = await createDelivery(
    f.tenant,
    { callOffId: f.callOffId, deliveryDate: '2019-01-20' },
    POSTING
  );
  await createLot(
    f.tenant,
    { deliveryId, nww: '10000', h2oPct: '40', deliveryDate: '2019-01-20' },
    POSTING
  );
  if (inspectionNumber) {
    await createInspectionLot(
      f.tenant,
      {
        deliveryId,
        inspector: 'Alex Stewart',
        inspectionDate: '2019-01-21',
        externalNumber: inspectionNumber,
      },
      POSTING
    );
  }
  return deliveryId;
}
