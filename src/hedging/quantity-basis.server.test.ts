import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { Tenant } from '../tenancy/tenant';
import { getProvenance } from '../provenance/provenance.server';
import { createTestDb, type TestDb } from '../test/db';
import { amount, add, toDecimalString } from '../units/decimal';
import { getRunLines, processRun, startRun } from '../valuation/runs.server';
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

  it('AC1 contained metal: 355 mt Ni at payable 90 % exposes 319.5 mt, Co derived from it', async () => {
    const id = await make({
      quantity: '355',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
    });
    expect(await kgOf(id)).toEqual({ ni: '319500.00000', co: '17750.00000' });
  });

  it('AC1 wet product: 1,000 mt WMT exposes 194.4 mt Ni and 10.8 mt Co payable', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'wet_product' });
    expect(await kgOf(id)).toEqual({ ni: '194400.00000', co: '10800.00000' });
  });

  it('AC1 dry product: 1,000 mt DMT exposes 360 mt Ni and 20 mt Co payable', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'dry_product' });
    expect(await kgOf(id)).toEqual({ ni: '360000.00000', co: '20000.00000' });
  });

  it('AC1 the valuation run takes the payable metal of a contained-metal contract', async () => {
    await make({ quantity: '355', quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' });
    const run = await startRun(tenant, { runDate: '2019-05-05' });
    await processRun(tenant, run.id);
    const lines = (await getRunLines(tenant, run.id)).filter((l) => l.metal === 'Nickel');
    const total = lines.reduce((t, l) => add(t, amount(l.quantityKg)), amount('0'));
    expect(toDecimalString(total, 5)).toBe('319500.00000');
  });

  it('AC1 the stored quantity names the basis in its provenance', async () => {
    const id = await make({ quantity: '1000', quantityBasis: 'dry_product' });
    const [ni] = await listMetalPricingLines(tenant, { contractId: id, kind: 'final' });
    const provenance = await getProvenance(tenant, 'pricing_line', ni?.id ?? '', 'quantityKg');
    expect(provenance?.latest.formula).toBe('DMT × metal% × payable%');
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
      expectedKg: '319500.00000',
      minKg: '287550.00000',
      maxKg: '351450.00000',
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
});
