import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { Tenant } from '../tenancy/tenant';
import { getProvenance } from '../provenance/provenance.server';
import { createTestDb, type TestDb } from '../test/db';
import { amount, add, toDecimalString } from '../units/decimal';
import { getRunLines, processRun, startRun } from '../valuation/runs.server';
import { hedgeContract } from './contract-sync.server';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { listHedgingLineRows } from './overview.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';

describe('exposure and valuation by quantity basis', () => {
  let db: TestDb;
  let tenant: Tenant;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
  });
  afterEach(async () => {
    await db.close();
  });

  const make = (item: Record<string, unknown>) =>
    createContract(
      tenant,
      sampleContract({
        startDate: '2018-12-01',
        deliveryDate: '2019-01-15',
        items: [
          {
            materialId: 'mat_m0001',
            unit: 'mt',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: '90',
                qpRule: 'month_average',
                qpOffset: 0,
              },
              {
                metalReferenceId: COBALT_REF,
                payablePct: '50',
                qpRule: 'fixed_month',
                qpMonth: '2019-04',
              },
            ],
            ...item,
          },
        ],
      }),
      '2018-12-01'
    );

  async function kgOf(contractId: string): Promise<{ ni: string; co: string }> {
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const sum = async (metal: string) => {
      const line = lines.find((l) => l.metal === metal);
      const hedging = await hedgingLinesFor(tenant, line?.id ?? '');
      return toDecimalString(
        hedging.reduce((t, h) => add(t, amount(h.quantityKg)), amount('0')),
        5
      );
    };
    return { ni: await sum('Nickel'), co: await sum('Cobalt') };
  }

  it('S-AC2 / B-AC2: 355 mt contained Ni exposes 355,000 kg Ni and 35,500 kg Co (no payable %); Co hedging lines sum to 35,500 kg', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
    });
    expect(await kgOf(id)).toEqual({ ni: '355000.00000', co: '35500.00000' });
  });

  it('S-AC3: wet basis, 1,000 mt WMT exposes 216 mt Ni and 21.6 mt Co at 100 %', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'wet_product' });
    expect(await kgOf(id)).toEqual({ ni: '216000.00000', co: '21600.00000' });
  });

  it('S-AC3: dry basis, 1,000 mt DMT exposes 400 mt Ni and 40 mt Co at 100 %', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'dry_product' });
    expect(await kgOf(id)).toEqual({ ni: '400000.00000', co: '40000.00000' });
  });

  it('S-AC1: the valuation run takes the contained metal of a contained-metal contract', async () => {
    await make({ quantity: '355', quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' });
    const run = await startRun(tenant, { runDate: '2019-05-05' });
    await processRun(tenant, run.id);
    const lines = (await getRunLines(tenant, run.id)).filter((l) => l.metal === 'Nickel');
    const total = lines.reduce((t, l) => add(t, amount(l.quantityKg)), amount('0'));
    expect(toDecimalString(total, 5)).toBe('355000.00000');
  });

  it('B-AC3: the stored quantity names the basis in its provenance, without payable %', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'dry_product' });
    const [ni] = await listMetalPricingLines(tenant, { contractId: id, kind: 'final' });
    const provenance = await getProvenance(tenant, 'pricing_line', ni?.id ?? '', 'quantityKg');
    expect(provenance?.latest.formula).toBe('DMT × metal%');
  });

  it('AC2 the exposure view shows min and max from the tolerance %', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '10',
    });
    const { exposure } = await listHedgingLineRows(tenant, { contractId: id });
    expect(exposure.find((e) => e.metal === 'Nickel')).toMatchObject({
      expectedKg: '355000.00000',
      minKg: '319500.00000',
      maxKg: '390500.00000',
    });
  });

  it('AC2 a contract without tolerance has min = max = expected', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '0',
    });
    const { exposure } = await listHedgingLineRows(tenant, { contractId: id });
    const ni = exposure.find((e) => e.metal === 'Nickel');
    expect([ni?.minKg, ni?.maxKg]).toEqual([ni?.expectedKg, ni?.expectedKg]);
  });

  it('AC3 a contract with no quantity basis keeps contained metal without the payable %', async () => {
    const id = await make({ quantity: '1000' });
    // 1,000 mt x 0.54 x 40 % = 216 mt Ni, 21.6 mt Co: payable 90 / 50 % is not applied.
    expect(await kgOf(id)).toEqual({ ni: '216000.00000', co: '21600.00000' });
  });

  it('B-AC3: the Co provenance formula is contained Ni x (metal% / Ni%), without payable %', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
    });
    const co = (await listMetalPricingLines(tenant, { contractId: id })).find(
      (l) => l.metal === 'Cobalt'
    );
    expect(co?.quantityKg).toBe('35500.00000');
    const provenance = await getProvenance(tenant, 'pricing_line', co?.id ?? '', 'quantityKg');
    expect(provenance?.latest.formula).toBe('contained Ni × (metal% ÷ Ni%)');
    expect((provenance?.latest.inputs ?? []).map((i) => i.name)).not.toContain('payable%');
  });

  it('B-AC5: stale payable-applied quantities are recalculated on the next save, through reversal lines', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
    });
    // Put back what the old rule stored: Co at 35,500 x 46 % = 16,330 kg (the KNOWN-line freeze is
    // bypassed only here, to build the old data).
    await db.execute('ALTER TABLE metal_hedging_lines DISABLE TRIGGER USER');
    await db.execute(
      `UPDATE metal_hedging_lines SET quantity_kg = quantity_kg * 16330 / 35500
        WHERE pricing_line_id IN (SELECT id FROM pricing_lines WHERE contract_id = $1 AND metal = 'Cobalt')`,
      [id]
    );
    await db.execute('ALTER TABLE metal_hedging_lines ENABLE TRIGGER USER');
    await db.execute(
      "UPDATE pricing_lines SET quantity_kg = 16330 WHERE contract_id = $1 AND metal = 'Cobalt'",
      [id]
    );
    expect((await kgOf(id)).co).toMatch(/^1632\d\.|^16330\./);
    await hedgeContract(tenant, id);
    const co = (await listMetalPricingLines(tenant, { contractId: id })).find(
      (l) => l.metal === 'Cobalt'
    );
    expect(co?.quantityKg).toBe('35500.00000');
    const lines = await hedgingLinesFor(tenant, co?.id ?? '');
    expect(lines.some((l) => l.isReversal)).toBe(true);
    const active = lines.filter((l) => !l.isReversal && !l.reversed);
    expect(
      toDecimalString(
        active.reduce((t, l) => add(t, amount(l.quantityKg)), amount('0')),
        5
      )
    ).toBe('35500.00000');
  });
});
