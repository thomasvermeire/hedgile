import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { getProvenance } from '../provenance/provenance.server';
import { priceFromKg } from '../prices/price-units';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import {
  HedgingLineNotFoundError,
  HedgingLineStateError,
  changeHedgingLine,
} from './change.server';
import { WORKBOOK } from './fixtures/quote-table';
import { getMetalPricingLine, hedgingLinesFor } from './hedging.server';
import { hedgingTotals, isActive } from './lines';
import { COBALT_REF, hedgileWithQuoteTable } from './test-support';

describe('freeze KNOWN hedging lines', () => {
  let db: TestDb;
  let tenant: Tenant;
  let pricingLineId: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    // Cobalt 35,500 kg on April 2019: 7 KNOWN hedging lines of about 5,071.43 kg.
    const contractId = await createContract(
      tenant,
      sampleContract({
        startDate: WORKBOOK.contractDate,
        endDate: '2019-12-31',
        deliveryDate: WORKBOOK.deliveryDate,
        items: [
          {
            materialId: 'mat_m0001',
            quantity: '1643518.51852',
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: COBALT_REF,
                payablePct: '46',
                qpRule: 'fixed_month',
                qpMonth: '2019-04',
              },
            ],
          },
        ],
      }),
      WORKBOOK.contractDate
    );
    pricingLineId =
      (
        await db.first<{ id: string }>('SELECT id FROM pricing_lines WHERE contract_id = $1', [
          contractId,
        ])
      )?.id ?? '';
  });
  afterEach(async () => {
    await db.close();
  });

  const lines = () => hedgingLinesFor(tenant, pricingLineId);

  it('AC1 editing a KNOWN line is impossible: the database refuses an update and the line stays as it was', async () => {
    const [line] = await lines();
    expect(line?.status).toBe('KNOWN');
    await expect(
      db.execute('UPDATE metal_hedging_lines SET quantity_kg = 1 WHERE id = $1', [line?.id])
    ).rejects.toThrow(/KNOWN hedging line cannot be changed/);
    await expect(
      db.execute('UPDATE metal_hedging_lines SET price = 1 WHERE id = $1', [line?.id])
    ).rejects.toThrow(/KNOWN/);
    expect((await lines())[0]).toEqual(line);
    // A change goes through reversal and new line: the original row is never touched.
    await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { quantityKg: '5000' },
      { today: '2026-12-08' }
    );
    expect((await lines()).find((l) => l.id === line?.id)).toMatchObject({
      quantityKg: line?.quantityKg,
      price: line?.price,
      status: 'KNOWN',
      reversed: true,
    });
  });

  it('AC2 a quantity change adds a negative reversal line and a new line, both with provenance', async () => {
    const [line] = await lines();
    const { reversalId, newLineId } = await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { quantityKg: '5000', reason: 'delivered quantity' },
      { today: '2026-12-08' }
    );
    const after = await lines();
    expect(after).toHaveLength(9);
    const reversal = after.find((l) => l.id === reversalId);
    expect(reversal).toMatchObject({
      isReversal: true,
      reversesLineId: line?.id,
      quantityKg: `-${line?.quantityKg}`,
      price: line?.price,
      quoteDay: line?.quoteDay,
    });
    const replacement = after.find((l) => l.id === newLineId);
    expect(replacement).toMatchObject({
      isReversal: false,
      quantityKg: '5000.00000',
      price: line?.price,
      status: 'KNOWN',
      quoteDay: line?.quoteDay,
    });
    const reversalQuantity = await getProvenance(
      tenant,
      'metal_hedging_line',
      reversalId,
      'quantity'
    );
    expect(reversalQuantity?.latest).toMatchObject({ trigger: 'manual', mode: 'manual' });
    expect(reversalQuantity?.latest.inputs?.map((i) => i.name)).toContain('reverses line');
    expect(
      (await getProvenance(tenant, 'metal_hedging_line', newLineId, 'quantity'))?.latest.formula
    ).toBe('changed by hand');
    expect(
      (await getProvenance(tenant, 'metal_hedging_line', newLineId, 'price'))?.latest.formula
    ).toBe('carried over from the line it replaces');
    const audit = await db.first<{ details: { reason: string } }>(
      "SELECT details FROM audit_log WHERE action = 'hedging_line.changed'"
    );
    expect(audit?.details.reason).toBe('delivered quantity');
  });

  it('AC2 a price change adds a reversal line and a new line with the new price', async () => {
    const [line] = await lines();
    const { newLineId } = await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { price: '35.5' },
      { today: '2026-12-08' }
    );
    const replacement = (await lines()).find((l) => l.id === newLineId);
    expect(replacement).toMatchObject({ price: '35.500000000000', quantityKg: line?.quantityKg });
    expect(
      (await getProvenance(tenant, 'metal_hedging_line', newLineId, 'price'))?.latest.formula
    ).toBe('changed by hand');
  });

  it('AC3 totals after the change equal the new figures', async () => {
    const before = await lines();
    expect(hedgingTotals(before).quantityKg).toBe('35500.00000');
    const [line] = before;
    await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { quantityKg: '5000', price: '40' },
      { today: '2026-12-08' }
    );
    const after = await lines();
    // The other six lines keep their quantity; the changed one now holds 5,000 kg.
    const others = before.slice(1).reduce((sum, l) => sum + Number(l.quantityKg), 0);
    expect(Number(hedgingTotals(after).quantityKg)).toBeCloseTo(others + 5000, 5);
    expect(after.filter(isActive)).toHaveLength(7);
    const expectedValue =
      before.slice(1).reduce((sum, l) => sum + Number(l.quantityKg) * Number(l.price), 0) +
      5000 * 40;
    expect(Number(hedgingTotals(after).valueUsd)).toBeCloseTo(expectedValue, 1);
    // The pricing line shows the average of its active hedging lines, with the new price in it.
    const pricing = await getMetalPricingLine(tenant, pricingLineId);
    const prices = before
      .slice(1)
      .map((l) => Number(l.price))
      .concat(40);
    expect(Number(pricing?.price)).toBeCloseTo(prices.reduce((a, b) => a + b, 0) / 7, 8);
    expect(priceFromKg(pricing?.price ?? '', 'kg')).toBe(
      (prices.reduce((a, b) => a + b, 0) / 7).toFixed(5)
    );
  });

  it('AC1 a line that was changed, or a reversal line, cannot be changed again; unknown lines and empty changes are refused', async () => {
    const [line] = await lines();
    const { reversalId } = await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { quantityKg: '5000' },
      { today: '2026-12-08' }
    );
    await expect(
      changeHedgingLine(tenant, line?.id ?? '', { quantityKg: '6000' }, { today: '2026-12-08' })
    ).rejects.toThrow(HedgingLineStateError);
    await expect(
      changeHedgingLine(tenant, reversalId, { quantityKg: '6000' }, { today: '2026-12-08' })
    ).rejects.toThrow(HedgingLineStateError);
    await expect(changeHedgingLine(tenant, 'nope', { quantityKg: '1' })).rejects.toThrow(
      HedgingLineNotFoundError
    );
    const second = (await lines()).filter(isActive)[1];
    await expect(changeHedgingLine(tenant, second?.id ?? '', {})).rejects.toThrow();
    await expect(
      changeHedgingLine(tenant, second?.id ?? '', { quantityKg: '-5' })
    ).rejects.toThrow();
    await expect(changeHedgingLine(tenant, second?.id ?? '', { price: '0' })).rejects.toThrow();
  });
});
