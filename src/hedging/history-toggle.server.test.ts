import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { Tenant } from '../tenancy/tenant';
import { createTestDb, type TestDb } from '../test/db';
import { changeHedgingLine } from './change.server';
import { WORKBOOK } from './fixtures/quote-table';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { hedgingSections } from './line-tabs';
import { listHedgingLineRows } from './overview.server';
import { COBALT_REF, hedgileWithQuoteTable } from './test-support';

describe('Hedging lines history toggle (6b1cfe08)', () => {
  let db: TestDb;
  let tenant: Tenant;
  let contractId: string;
  let pricingLineId: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    // Cobalt 35,500 kg on April 2019: 7 KNOWN hedging lines of about 5,071.43 kg.
    contractId = await createContract(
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

  it('AC6 the reversed line and its reversal stay on the daily hedging report (original negative, new positive) while the contract tab only hides them', async () => {
    const [line] = await hedgingLinesFor(tenant, pricingLineId);
    const { reversalId, newLineId } = await changeHedgingLine(
      tenant,
      line?.id ?? '',
      { quantityKg: '5000' },
      { today: '2026-12-08' }
    );
    const report = await listHedgingLineRows(tenant, { contractId });
    expect(report.lines).toHaveLength(9);
    const byId = new Map(report.lines.map((l) => [l.id, l]));
    expect(byId.get(line?.id ?? '')).toMatchObject({
      reversed: true,
      quantityKg: line?.quantityKg,
    });
    expect(byId.get(reversalId)).toMatchObject({
      isReversal: true,
      reversesLineId: line?.id,
      quantityKg: `-${line?.quantityKg}`,
    });
    expect(byId.get(newLineId)).toMatchObject({ isReversal: false, quantityKg: '5000.00000' });
    // the reversal still comes right after the line it reverses on the report
    const ids = report.lines.map((l) => l.id);
    expect(ids.indexOf(reversalId)).toBe(ids.indexOf(line?.id ?? '') + 1);

    // the contract tab marks the pair as history (display only) and keeps every record
    const pricing = await listMetalPricingLines(tenant, { kind: 'final' });
    const [co] = hedgingSections(report.lines, pricing, 3);
    const rows = [...(co?.fixed.rows ?? []), ...(co?.open.rows ?? [])];
    expect(rows).toHaveLength(9);
    expect(
      rows
        .filter((r) => r.history)
        .map((r) => r.line.id)
        .sort()
    ).toEqual([line?.id, reversalId].sort());
    expect(co?.total.count).toBe(7);
    // reading the tab writes nothing: the stored lines are as before
    expect(await hedgingLinesFor(tenant, pricingLineId)).toHaveLength(9);
  });
});
