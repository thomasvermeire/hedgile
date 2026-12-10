/** Shared setup of the process-object tests (contracts, deliveries, lots, quality, invoices). */
import { call, seedOrgWithUser, signedInCookie, testApp, type TestApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';

export interface Setup {
  t: TestApp;
  cookie: string;
}

/** The real app with organisation Hedgile, its demo master data and one signed-in user. */
export async function setupApp(): Promise<Setup> {
  const t = await testApp();
  await seedOrgWithUser(t.db as TestDb, {
    orgId: 'org_hedgile',
    orgName: 'Hedgile',
    userId: 'u1',
    email: 'a@x.test',
    role: 'admin',
  });
  await runSqlFile(t.db as TestDb, 'db/reset-demo.sql');
  return { t, cookie: await signedInCookie(t.env, 'u1', 'org_hedgile') };
}

/** A purchase contract as the Glencore specimen: M-0001 with Ni and Co priced on their references. */
export function sampleContract(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: '2019-01-01',
    endDate: '2019-12-31',
    currency: 'USD',
    provisionalPct: '90',
    fixedCosts: '1500',
    freightReimbursement: '250',
    spotExchangeRate: '1',
    deliveryDate: '2019-02-15',
    charges: [
      { code: 'S&H', description: 'Shipping and handling', amountPerWmt: '80' },
      { code: 'TC', description: 'Treatment charge', amountPerWmt: '35' },
    ],
    containerLimits: [
      { containerType: 'QNVU/RNOU', maxWmt: '80' },
      { containerType: 'Half height', maxWmt: '90' },
    ],
    items: [
      {
        materialId: 'mat_m0001',
        quantity: '5000',
        unit: 'mt',
        tolerancePct: '10',
        qualitySpec: 'Ni 40% min on dry weight',
        pricing: [
          {
            metalReferenceId: 'ref_lme_ni_cash',
            payablePct: '75',
            qpRule: 'first_n_business_days',
            qpN: 10,
            qpOffset: 1,
          },
          {
            metalReferenceId: 'ref_mb_co_mbll',
            payablePct: '65',
            qpRule: 'fixed_month',
            qpMonth: '2019-03',
            quantity: '4000',
            unit: 'mt',
          },
        ],
      },
    ],
    ...overrides,
  };
}

export async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** Create the sample contract through the API; returns its id. */
export async function createSampleContract(
  { t, cookie }: Setup,
  overrides: Record<string, unknown> = {}
): Promise<string> {
  const res = await call(t.app, t.env, 'POST', '/api/contracts', {
    cookie,
    body: sampleContract(overrides),
  });
  if (res.status !== 201) throw new Error(`Contract not created: ${await res.text()}`);
  return (await json<{ id: string }>(res)).id;
}

export interface SampleChain {
  contractId: string;
  itemId: string;
  callOffId: string;
  deliveryId: string;
  lotId: string;
}

/** The sample contract with one call-off, one delivery and one lot (NWW 50 000 kg, 46 % H2O, Ni 40 %). */
export async function createSampleChain(s: Setup): Promise<SampleChain> {
  const post = async (path: string, body: unknown): Promise<string> => {
    const res = await call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
    if (res.status !== 201) throw new Error(`${path}: ${await res.text()}`);
    return (await json<{ id: string }>(res)).id;
  };
  const contractId = await createSampleContract(s);
  const detail = await json<{ items: { id: string }[] }>(
    await call(s.t.app, s.t.env, 'GET', `/api/contracts/${contractId}`, { cookie: s.cookie })
  );
  const itemId = detail.items[0]?.id ?? '';
  const callOffId = await post('/api/call-offs', {
    contractId,
    itemId,
    quantity: '2000',
    unit: 'mt',
    callOffDate: '2019-02-01',
  });
  const deliveryId = await post('/api/deliveries', { callOffId, deliveryDate: '2019-03-01' });
  const lotId = await post('/api/lots', {
    deliveryId,
    nww: '50000',
    h2oPct: '46',
    deliveryDate: '2019-03-05',
    storageLocationId: 'sloc_hedgile_hk_main',
    elements: [{ element: 'Ni', percentage: '40' }],
  });
  return { contractId, itemId, callOffId, deliveryId, lotId };
}

/**
 * `sampleContract` as the draft page's confirm form sends it: the charge lines as the draft reads them
 * (name, a negative unit cost for a deduction, unit basis, currency), which the confirm maps to contract charges.
 */
export function sampleContractConfirmBody(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return sampleContract({
    charges: [
      { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Treatment charge', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ],
    ...overrides,
  });
}
