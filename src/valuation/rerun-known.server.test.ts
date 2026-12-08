/**
 * Story "Re-run KNOWN lines for a chosen scope": a default run keeps every KNOWN hedging line at its frozen
 * price; a run with `includeKnown` re-prices the KNOWN lines of the chosen period, metal or contract from the
 * price table, and leaves out what is outside the scope.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../test/db';
import type { RunLine } from './lines';
import type { RunScope } from './runs';
import { getRunLines, processRun, startRun } from './runs.server';
import { RUN_DATE, workbookScenario, type WorkbookScenario } from './test-support';

/** The quote day whose published nickel price the tests change after the lines were made KNOWN. */
const CHANGED_DAY = '2019-01-15';
const NEW_PRICE = 20;

describe('re-run KNOWN lines for a chosen scope', () => {
  let db: TestDb;
  let s: WorkbookScenario;

  beforeEach(async () => {
    db = await createTestDb();
    s = await workbookScenario(db);
    await db.execute(
      `UPDATE prices SET value = ${NEW_PRICE}
        WHERE metal_reference_id = 'ref_lme_ni_cash' AND price_date = '${CHANGED_DAY}'`
    );
  });
  afterEach(async () => {
    await db.close();
  });

  async function linesOf(scope?: RunScope): Promise<RunLine[]> {
    const run = await startRun(
      s.tenant,
      scope ? { runDate: RUN_DATE, scope } : { runDate: RUN_DATE }
    );
    await processRun(s.tenant, run.id);
    return getRunLines(s.tenant, run.id);
  }
  const onChangedDay = (lines: RunLine[]) =>
    lines.filter((l) => l.metal === 'Nickel' && l.quoteDay === CHANGED_DAY && !l.isReversal);

  it('AC1 a default run skips KNOWN lines: they keep their frozen price', async () => {
    const lines = await linesOf();
    const known = lines.filter((l) => l.storedStatus === 'KNOWN');
    expect(known.length).toBeGreaterThan(0);
    const changed = onChangedDay(known);
    expect(changed.length).toBeGreaterThan(0);
    for (const line of changed) expect(Number(line.price)).not.toBe(NEW_PRICE);
  });

  it('AC1 a scope without includeKnown still keeps KNOWN lines frozen', async () => {
    const changed = onChangedDay(
      await linesOf({ periodFrom: CHANGED_DAY, periodTo: CHANGED_DAY, metals: ['Nickel'] })
    );
    expect(changed.length).toBeGreaterThan(0);
    for (const line of changed) expect(Number(line.price)).not.toBe(NEW_PRICE);
  });

  it('AC2 a re-run for a chosen period re-prices the KNOWN lines of that period only', async () => {
    const lines = await linesOf({
      periodFrom: CHANGED_DAY,
      periodTo: CHANGED_DAY,
      includeKnown: true,
    });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.quoteDay).toBe(CHANGED_DAY);
    const changed = onChangedDay(lines);
    expect(changed.length).toBeGreaterThan(0);
    for (const line of changed) expect(Number(line.price)).toBe(NEW_PRICE);
  });

  it('AC2 a re-run for a chosen metal re-prices the KNOWN lines of that metal only', async () => {
    const lines = await linesOf({ metals: ['Nickel'], includeKnown: true });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.metal).toBe('Nickel');
    for (const line of onChangedDay(lines)) expect(Number(line.price)).toBe(NEW_PRICE);
  });

  it('AC2 a re-run for a chosen contract re-prices the KNOWN lines of that contract only', async () => {
    const lines = await linesOf({ contractId: s.purchase.contractId, includeKnown: true });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.contractId).toBe(s.purchase.contractId);
    const changed = onChangedDay(lines);
    expect(changed.length).toBeGreaterThan(0);
    for (const line of changed) expect(Number(line.price)).toBe(NEW_PRICE);
  });
});
