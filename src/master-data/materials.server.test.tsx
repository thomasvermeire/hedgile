import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { TypicalAnalysis } from './TypicalAnalysis';
import { createTestDb, type TestDb } from '../test/db';
import type { Tenant } from '../tenancy/tenant';
import {
  createMaterial,
  defaultQualityFromTypicalAnalysis,
  DuplicateInternalNumberError,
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

  const m0001 = {
    code: 'M-0001',
    name: 'Intermediate Product of Nickel Metallurgy',
    metal: 'Nickel',
    internalNumber: 'M-0001',
    productFamily: 'Ni',
    subgroup: 'Int',
    payableMetals: ['Ni', 'Co'],
    typicalAnalysis: [
      { element: 'H2O', percentage: '46', basis: 'NWW' },
      { element: 'Ni', percentage: '40', basis: 'NDW' },
      { element: 'Co', percentage: '4', basis: 'NDW' },
    ],
    minStock: '750000',
    leadTimeDays: 90,
    minReorder: '750000',
  };

  it('AC1 M-0001 shows its typical analysis as TA', async () => {
    const id = await createMaterial(tenant, materialInput.parse(m0001));
    const material = await getMaterial(tenant, id);
    expect(material).toMatchObject({
      internalNumber: 'M-0001',
      productFamily: 'Ni',
      subgroup: 'Int',
      payableMetals: ['Ni', 'Co'],
      typicalAnalysis: m0001.typicalAnalysis,
      stockUom: 'kg',
      minStock: '750000',
      leadTimeDays: 90,
      minReorder: '750000',
      dangerousGoods: false,
    });
    const html = renderToStaticMarkup(<TypicalAnalysis lines={material?.typicalAnalysis ?? []} />);
    expect(html).toContain('TA');
    expect(html).toContain('H2O 46% NWW · Ni 40% NDW · Co 4% NDW');
  });

  it('AC1 allows more than two payable metals and replaces the analysis on edit', async () => {
    const id = await createMaterial(
      tenant,
      materialInput.parse({ ...m0001, payableMetals: ['Ni', 'Co', 'Cu', 'Zn'] })
    );
    expect((await getMaterial(tenant, id))?.payableMetals).toEqual(['Ni', 'Co', 'Cu', 'Zn']);
    await updateMaterial(
      tenant,
      id,
      materialInput.parse({
        ...m0001,
        typicalAnalysis: [{ element: 'Ni', percentage: '41.5', basis: 'NDW' }],
      })
    );
    expect((await getMaterial(tenant, id))?.typicalAnalysis).toEqual([
      { element: 'Ni', percentage: '41.5', basis: 'NDW' },
    ]);
  });

  it('AC1 refuses bad analysis, bad payable metals and a duplicate internal number', async () => {
    const bad = (patch: object) => materialInput.safeParse({ ...m0001, ...patch }).success;
    expect(bad({ typicalAnalysis: [{ element: 'Ni', percentage: '140', basis: 'NDW' }] })).toBe(
      false
    );
    expect(bad({ typicalAnalysis: [{ element: 'Ni', percentage: '4', basis: 'XYZ' }] })).toBe(
      false
    );
    expect(bad({ payableMetals: ['Nx'] })).toBe(false);
    expect(bad({ payableMetals: ['Ni', 'Ni'] })).toBe(false);
    expect(bad({ minStock: '-5' })).toBe(false);
    expect(bad({ leadTimeDays: 1.5 })).toBe(false);
    await createMaterial(tenant, materialInput.parse(m0001));
    await expect(
      createMaterial(tenant, materialInput.parse({ ...m0001, code: 'M-0002' }))
    ).rejects.toBeInstanceOf(DuplicateInternalNumberError);
  });

  it('AC2 a contract item defaults its quality from the TA', async () => {
    const id = await createMaterial(tenant, materialInput.parse(m0001));
    const quality = await defaultQualityFromTypicalAnalysis(tenant, id);
    expect(quality?.stage).toMatchObject({ code: 'TA' });
    expect(quality?.lines).toEqual(m0001.typicalAnalysis);
  });

  it('AC2 gives no default for an unknown material or when TA is not active', async () => {
    expect(await defaultQualityFromTypicalAnalysis(tenant, 'mat_nope')).toBeNull();
    const id = await createMaterial(tenant, materialInput.parse(m0001));
    await db.exec("UPDATE quality_stages SET status = 'inactive' WHERE code = 'TA'");
    expect(await defaultQualityFromTypicalAnalysis(tenant, id)).toEqual({ stage: null, lines: [] });
  });
});
