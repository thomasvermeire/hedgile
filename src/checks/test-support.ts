/**
 * The hackathon specimen as a chain in the test database: purchase order P118317 (Glencore,
 * material M-0001, sheet PO of the owner's workbook), its call-off, delivery and lot, and the
 * December 2018 prices of the provisional quotational period (sheet PO, "Provisional Invoice":
 * Ni 8.015 USD/kg = 8,015 USD/t over the first 10 LME days, Co 30.5 USD/kg = 13.8346 USD/lb over
 * the 4 MB days of 3-14 December).
 */
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import { runSqlFile, type TestDb } from '../test/db';
import { json, setupApp, type Setup } from '../contracts/test-support';

export { setupApp, type Setup };

/** Like `setupApp`, with an injectable outbound fetch (Claude) and settings. */
export async function setupAppWith(opts: {
  fetch?: typeof fetch;
  env?: Partial<Env>;
}): Promise<Setup> {
  const t = await testApp({
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.env ? { env: opts.env } : {}),
  });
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

export const post = async (s: Setup, path: string, body: unknown): Promise<string> => {
  const res = await call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  if (res.status !== 201) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await json<{ id: string }>(res)).id;
};

export const get = async <T>(s: Setup, path: string): Promise<T> => {
  const res = await call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return json<T>(res);
};

/** Ni 10 LME days and Co 4 MB days of 3-14 December 2018, in USD/kg. */
export async function seedDecember2018Prices(db: TestDb): Promise<void> {
  const ni = [
    '2018-12-03',
    '2018-12-04',
    '2018-12-05',
    '2018-12-06',
    '2018-12-07',
    '2018-12-10',
    '2018-12-11',
    '2018-12-12',
    '2018-12-13',
    '2018-12-14',
  ];
  const co = ['2018-12-05', '2018-12-07', '2018-12-12', '2018-12-14'];
  const rows = (ref: string, dates: string[], value: string) =>
    dates.map(
      (d) => `('chk_${ref}_${d}', 'org_hedgile', '${ref}', '${d}', ${value}, 'manual', '${d}')`
    );
  await db.exec(`
    DELETE FROM prices WHERE organisation_id = 'org_hedgile' AND price_date >= '2018-12-01' AND price_date <= '2018-12-31';
    INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date) VALUES
    ${[...rows('ref_lme_ni_cash', ni, '8.015'), ...rows('ref_mb_co_mbll', co, '30.5')].join(',\n')};
  `);
}

/**
 * Contract quality of P118317: the typical analysis only (46 % H2O NWW, 40 % Ni, 4 % Co NDW). The contract
 * sets no minimum or maximum (owner's decision, 08/12), so the spec check reports "no limit".
 */
export const specimenQuality = [
  { element: 'H2O', percentage: '46', basis: 'NWW', minPct: null, maxPct: null },
  { element: 'Ni', percentage: '40', basis: 'NDW', minPct: null, maxPct: null },
  { element: 'Co', percentage: '4', basis: 'NDW', minPct: null, maxPct: null },
] as const;

/**
 * Illustrative limits, NOT the contract's: used only to prove that the spec check highlights a value
 * outside a minimum or maximum. H2O 40-50 % (NWW), Ni 38-42 %, Co 2-5 % (NDW).
 */
export const illustrativeLimits = [
  { element: 'H2O', percentage: '46', basis: 'NWW', minPct: '40', maxPct: '50' },
  { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: '42' },
  { element: 'Co', percentage: '4', basis: 'NDW', minPct: '2', maxPct: '5' },
] as const;

export interface SpecimenOptions {
  /** NWW and water % of the lot, and its metal percentages (default: the provisional specimen). */
  lot?: { nww: string; h2oPct: string; ni: string; co: string };
  /** The contract item's quality table (default: the typical analysis of P118317, no limits). */
  quality?: typeof specimenQuality | typeof illustrativeLimits;
}

export interface Specimen {
  contractId: string;
  itemId: string;
  callOffId: string;
  deliveryId: string;
  lotId: string;
}

/**
 * Purchase contract P118317 with a call-off of 1,643,518.52 kg, one delivery (2018-12-13) and one
 * lot. The default lot is the provisional specimen: 1,826,872 kg NWW, 48 % water, Ni 38.7 %, Co 2.5 %.
 */
export async function createSpecimen(s: Setup, options: SpecimenOptions = {}): Promise<Specimen> {
  const lot = options.lot ?? { nww: '1826872', h2oPct: '48', ni: '38.7', co: '2.5' };
  const contractId = await post(s, '/api/contracts', {
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: '2018-11-18',
    endDate: '2019-12-31',
    currency: 'USD',
    provisionalPct: '90',
    spotExchangeRate: '1',
    deliveryDate: '2018-12-13',
    charges: [
      { code: 'S&H', amountPerWmt: '80' },
      { code: 'TC', amountPerWmt: '35' },
    ],
    items: [
      {
        materialId: 'mat_m0001',
        quantity: '1643.51852',
        unit: 'mt',
        tolerancePct: '10',
        quality: options.quality ?? specimenQuality,
        pricing: [
          {
            metalReferenceId: 'ref_lme_ni_cash',
            payablePct: '70',
            qpRule: 'first_n_business_days',
            qpN: 10,
            qpOffset: 1,
            quantity: '355000',
            unit: 'kg',
          },
          {
            metalReferenceId: 'ref_mb_co_mbll',
            payablePct: '46',
            qpRule: 'first_n_business_days',
            qpN: 4,
            qpOffset: 1,
            quantity: '35500',
            unit: 'kg',
          },
        ],
      },
    ],
    postingDate: '2018-11-18',
  });
  const detail = await get<{ items: { id: string }[] }>(s, `/api/contracts/${contractId}`);
  const itemId = detail.items[0]?.id ?? '';
  const callOffId = await post(s, '/api/call-offs', {
    contractId,
    itemId,
    quantity: '1643.51852',
    unit: 'mt',
    callOffDate: '2018-11-18',
    postingDate: '2018-11-18',
  });
  const deliveryId = await post(s, '/api/deliveries', {
    callOffId,
    deliveryDate: '2018-12-13',
    postingDate: '2018-12-13',
  });
  const lotId = await post(s, '/api/lots', {
    deliveryId,
    nww: lot.nww,
    h2oPct: lot.h2oPct,
    deliveryDate: '2018-12-13',
    postingDate: '2018-12-13',
    storageLocationId: 'sloc_hedgile_hk_main',
    elements: [
      { element: 'Ni', percentage: lot.ni },
      { element: 'Co', percentage: lot.co },
    ],
  });
  return { contractId, itemId, callOffId, deliveryId, lotId };
}

/** An analysis of a lot under a stage (qs_pa = PA, qs_fa = FA) with H2O, Ni and Co. */
export async function addAnalysis(
  s: Setup,
  lotId: string,
  stageId: 'qs_pa' | 'qs_fa' | 'qs_ta',
  values: { h2o: string; ni: string; co: string }
): Promise<string> {
  return post(s, '/api/analyses', {
    lotId,
    stageId,
    analysisDate: '2018-12-20',
    postingDate: '2018-12-20',
    elements: [
      { element: 'H2O', percentage: values.h2o, basis: 'NWW' },
      { element: 'Ni', percentage: values.ni, basis: 'NDW' },
      { element: 'Co', percentage: values.co, basis: 'NDW' },
    ],
  });
}
