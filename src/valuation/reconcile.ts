/**
 * Field-by-field comparison of a Metal Report with the figures of the owner's workbook (sheet "Metal Report",
 * fixtures/workbook.ts). Pure; used by the reconciliation tests, whose failure fails CI.
 */
import { WORKBOOK_METAL_REPORT } from './fixtures/workbook';
import type { MetalReport } from './report';

export interface Mismatch {
  metal: string;
  row: string;
  field: 'kg' | 'valueUsd' | 'unitPrice';
  expected: number;
  actual: number | null;
}

/** The workbook shows kg to the unit or more, USD to the cent and prices to 6 decimals. */
export const TOLERANCE = { kg: 0.00001, valueUsd: 0.005, unitPrice: 0.0000005 } as const;

type Expected = Record<string, readonly number[]>;

/** Every figure of every row of the reference, compared with the report; the differences are listed. */
export function compareToWorkbook(
  reports: readonly MetalReport[],
  reference: Record<string, unknown> = WORKBOOK_METAL_REPORT
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  for (const metal of ['Cobalt', 'Nickel']) {
    const expected = reference[metal] as Expected;
    const report = reports.find((r) => r.metal === metal);
    for (const [rowKey, figures] of Object.entries(expected)) {
      const row = report?.rows.find((r) => r.key === rowKey);
      const fields = ['kg', 'valueUsd', 'unitPrice'] as const;
      fields.forEach((field, i) => {
        const want = figures[i];
        if (want === undefined) return;
        const text = row?.[field] ?? null;
        const actual = text === null ? null : Number(text);
        if (actual === null || Math.abs(actual - want) > TOLERANCE[field] + 1e-12) {
          mismatches.push({ metal, row: rowKey, field, expected: want, actual });
        }
      });
    }
  }
  return mismatches;
}
