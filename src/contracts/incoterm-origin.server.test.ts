import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from '../hedging/test-support';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { createContract, getContract, listContracts, updateContract } from './contracts.server';
import { incotermRules, incotermText } from './incoterms';

const pricing = [
  { metalReferenceId: NICKEL_REF, payablePct: '70', qpRule: 'month_average', qpOffset: 1 },
  { metalReferenceId: COBALT_REF, payablePct: '46', qpRule: 'fixed_month', qpMonth: '2019-04' },
];

function glencore(
  extra: Record<string, unknown> = {},
  item: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: '2018-11-18',
    endDate: '2019-04-30',
    currency: 'USD',
    deliveryDate: '2018-12-15',
    items: [{ materialId: 'mat_m0001', quantity: '355', unit: 'mt', pricing, ...item }],
    ...extra,
  };
}

const issue = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ZodError) return error.issues[0];
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('incoterm and country of origin on a contract', () => {
  let db: TestDb;
  let tenant: Tenant;
  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });
  const create = (input: Record<string, unknown>) => createContract(tenant, input, '2018-11-18');

  it('AC1 stores the rule, the named place and the version, 2020 unless 2010 is given', async () => {
    const id = await create(
      glencore({ incoterm: 'FOB', incotermPlace: 'Port of Prony Bay, New Caledonia' })
    );
    expect(await getContract(tenant, id)).toMatchObject({
      incoterm: 'FOB',
      incotermPlace: 'Port of Prony Bay, New Caledonia',
      incotermVersion: '2020',
    });
    const old = await create(
      glencore({ incoterm: 'cif', incotermPlace: 'Rotterdam', incotermVersion: '2010' })
    );
    expect(await getContract(tenant, old)).toMatchObject({
      incoterm: 'CIF',
      incotermVersion: '2010',
    });
    expect(incotermRules).toHaveLength(11);
    for (const rule of incotermRules) {
      const made = await create(glencore({ incoterm: rule }));
      expect((await getContract(tenant, made))?.incoterm).toBe(rule);
    }
  });

  it('AC1 refuses an unknown rule, an unknown version and a place without a rule', async () => {
    const unknown = await issue(create(glencore({ incoterm: 'FOT' })));
    expect(unknown?.path).toEqual(['incoterm']);
    expect(unknown?.message).toMatch(/Incoterms 2020 rule.*EXW.*DDP/);
    expect(
      (await issue(create(glencore({ incoterm: 'FOB', incotermVersion: '2000' }))))?.path
    ).toEqual(['incotermVersion']);
    const orphan = await issue(create(glencore({ incotermPlace: 'Rotterdam' })));
    expect(orphan?.path).toEqual(['incoterm']);
    expect(await listContracts(tenant)).toHaveLength(0);
  });

  it('AC1 an update changes and clears the incoterm; a rule never takes a version of its own', async () => {
    const id = await create(glencore({ incoterm: 'FOB', incotermPlace: 'Prony' }));
    await updateContract(tenant, id, glencore({ incoterm: 'DAP', incotermPlace: 'Hong Kong' }));
    expect(await getContract(tenant, id)).toMatchObject({
      incoterm: 'DAP',
      incotermPlace: 'Hong Kong',
    });
    await updateContract(
      tenant,
      id,
      glencore({ incoterm: '', incotermPlace: '', incotermVersion: '2020' })
    );
    expect(await getContract(tenant, id)).toMatchObject({
      incoterm: null,
      incotermPlace: null,
      incotermVersion: null,
    });
  });

  it('AC1 words the incoterm for display', () => {
    expect(
      incotermText({ incoterm: 'FOB', incotermPlace: 'Port of Prony Bay', incotermVersion: '2020' })
    ).toBe('FOB Port of Prony Bay (Incoterms 2020)');
    expect(incotermText({ incoterm: null })).toBe('');
  });

  it('AC2 an item stores the country of origin as an ISO code with the text as printed', async () => {
    const id = await create(glencore({}, { originCountry: 'nc', originText: 'New Caledonia' }));
    const item = (await getContract(tenant, id))?.items[0];
    expect(item).toMatchObject({ originCountry: 'NC', originText: 'New Caledonia' });
    await updateContract(
      tenant,
      id,
      glencore({}, { originCountry: 'ID', originText: 'Indonesia' })
    );
    expect((await getContract(tenant, id))?.items[0]).toMatchObject({ originCountry: 'ID' });
  });

  it('AC2 refuses a country that is not an ISO 3166 code', async () => {
    const bad = await issue(create(glencore({}, { originCountry: 'New Caledonia' })));
    expect(bad?.path).toEqual(['items', 0, 'originCountry']);
    expect(bad?.message).toMatch(/country/i);
    expect((await issue(create(glencore({}, { originCountry: 'XX' }))))?.path).toEqual([
      'items',
      0,
      'originCountry',
    ]);
  });

  it('AC3 the new columns are nullable with no default and an older contract reads null', async () => {
    const columns = await db.query<{
      table_name: string;
      column_name: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns
        WHERE (table_name = 'contracts' AND column_name IN ('incoterm', 'incoterm_place', 'incoterm_version'))
           OR (table_name = 'contract_items' AND column_name IN ('origin_country', 'origin_text'))`
    );
    expect(columns).toHaveLength(5);
    for (const c of columns) {
      expect(c.is_nullable).toBe('YES');
      expect(c.column_default).toBeNull();
    }
    // a contract written without the new fields (as before the migration) reads them as null
    const id = await create(glencore());
    expect(await getContract(tenant, id)).toMatchObject({
      incoterm: null,
      incotermPlace: null,
      incotermVersion: null,
    });
    expect((await getContract(tenant, id))?.items[0]).toMatchObject({
      originCountry: null,
      originText: null,
    });
    expect((await listContracts(tenant))[0]).toMatchObject({ incoterm: null });
  });
});
