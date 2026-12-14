import { describe, expect, it } from 'vitest';
import {
  contractPenalties,
  inPenaltyUnit,
  penaltyFigureText,
  sourcePenalty,
  stagePenalty,
  type PenaltyAssay,
  type PenaltySource,
} from './penalty-engine';
import type { Penalty } from './penalties';
import { amount, toDecimalString } from '../units/decimal';

/** The schedule of the story: As 0.20 % free, 3.00 per 0.10 % (pro rata); Hg 10 ppm free, 1.00 per 4 ppm. */
const row = (over: Partial<Penalty> & Pick<Penalty, 'lineNo' | 'elements'>): Penalty => ({
  itemLineNo: null,
  unit: 'pct',
  freeLimit: '0.2',
  step: '0.1',
  ratePerStep: '3',
  currency: 'USD',
  rateBasis: 'dmt',
  rejectionLimit: null,
  proRata: true,
  cap: null,
  ...over,
});
const asRow = row({ lineNo: 1, elements: 'As', rejectionLimit: '0.5' });
const hgRow = row({
  lineNo: 2,
  elements: 'Hg',
  unit: 'ppm',
  freeLimit: '10',
  step: '4',
  ratePerStep: '1',
  proRata: false,
});
const sbRow = row({ lineNo: 3, elements: 'Sb', freeLimit: '0.1', step: '0.05', ratePerStep: '2' });
const schedule = [asRow, hgRow, sbRow];

const dry = (pairs: Record<string, string>): PenaltyAssay[] =>
  Object.entries(pairs).map(([element, percentage]) => ({ element, percentage, basis: 'NDW' }));

/** A lot of 5,000 dmt (NWW 6,250 t at 20 % moisture). */
const lot = (
  provisional: Record<string, string> | null,
  final: Record<string, string> | null = null
): PenaltySource => ({
  kind: 'lot',
  id: 'lot1',
  number: 'PC000001/01/1/01',
  contractId: 'c1',
  itemLineNo: 1,
  nwwKg: '6250000',
  ndwKg: '5000000',
  provisional: provisional ? { stageCode: 'PA', analysisId: 'a1', assays: dry(provisional) } : null,
  final: final ? { stageCode: 'FA', analysisId: 'a2', assays: dry(final) } : null,
});

// Hg 14 ppm is 0.0014 %; Sb at its free limit
const story = { As: '0.32', Hg: '0.0014', Sb: '0.1', Ni: '40' };

describe('penalty engine', () => {
  it('AC1 As 0.32 % and Hg 14 ppm, everything else at or below its free limit, give exactly US$4.60 per dmt (3.60 + 1.00)', () => {
    const result = stagePenalty('provisional', schedule, lot(story));
    expect(result.status).toBe('calculated');
    expect(result.lines.map((l) => [l.elements, l.assay, l.steps, l.perUnit])).toEqual([
      ['As', '0.32', '1.2', '3.60'],
      ['Hg', '14', '1', '1.00'],
      ['Sb', '0.1', '0', '0.00'],
    ]);
    expect(result.perDmt).toBe('4.60');
    expect(result.perWmt).toBeNull();
    // ppm and g/dmt are % × 10,000, exactly
    expect(toDecimalString(inPenaltyUnit(amount('0.0014'), 'ppm'))).toBe('14');
    expect(toDecimalString(inPenaltyUnit(amount('0.0014'), 'g_per_dmt'))).toBe('14');
  });

  it('AC2 with pro rata on, As 0.25 % gives US$1.50/dmt; with pro rata off it gives US$0.00', () => {
    const on = stagePenalty('provisional', [asRow], lot({ As: '0.25' }));
    expect(on.lines[0]).toMatchObject({ steps: '0.5', perUnit: '1.50' });
    expect(on.perDmt).toBe('1.50');
    const off = stagePenalty('provisional', [{ ...asRow, proRata: false }], lot({ As: '0.25' }));
    expect(off.lines[0]).toMatchObject({ steps: '0', perUnit: '0.00' });
    expect(off.perDmt).toBe('0.00');
    // whole steps only: 0.32 % is one whole step
    const whole = stagePenalty('provisional', [{ ...asRow, proRata: false }], lot({ As: '0.32' }));
    expect(whole.perDmt).toBe('3.00');
  });

  it('AC3 amount = total per dmt × dry weight (4.60 × 5,000 = US$23,000.00), per element and in total', () => {
    const result = stagePenalty('provisional', schedule, lot(story));
    expect(result.lines.map((l) => [l.elements, l.amount])).toEqual([
      ['As', '18000.00'],
      ['Hg', '5000.00'],
      ['Sb', '0.00'],
    ]);
    expect(result.amount).toBe('23000.00');
    expect(penaltyFigureText(result.amount, 'US$')).toBe('US$ 23,000.00');
    // a wmt row uses the wet tonnes (6,250 t), a cap limits the per-unit penalty, a sum adds the assays
    const pbZn = row({
      lineNo: 4,
      elements: 'Pb+Zn',
      freeLimit: '3',
      step: '1',
      ratePerStep: '1.5',
      rateBasis: 'wmt',
      cap: '2',
    });
    const wet = stagePenalty('provisional', [pbZn], lot({ Pb: '2', Zn: '2.5' }));
    expect(wet.lines[0]).toMatchObject({ assay: '4.5', perUnit: '2.00', capped: true });
    expect(wet.perWmt).toBe('2.00');
    expect(wet.amount).toBe('12500.00');
  });

  it('AC4 provisional and final are worked out side by side; the value deducts final once it exists', () => {
    const both = sourcePenalty(schedule, lot(story, { ...story, As: '0.25' }));
    expect(both.provisional.perDmt).toBe('4.60');
    expect(both.final.perDmt).toBe('2.50');
    expect(both.applied).toBe('final');
    expect(both.appliedAmount).toBe('12500.00');
    const onlyProvisional = sourcePenalty(schedule, lot(story));
    expect(onlyProvisional.final.status).toBe('no_analysis');
    expect(onlyProvisional.applied).toBe('provisional');
    expect(onlyProvisional.appliedAmount).toBe('23000.00');
    // a wet-basis assay is taken to dry: 0.256 % on NWW of 6,250 t over 5,000 dmt = 0.32 % dry
    const wet = stagePenalty('provisional', [asRow], {
      ...lot(null),
      provisional: {
        stageCode: 'PA',
        analysisId: null,
        assays: [{ element: 'As', percentage: '0.256', basis: 'NWW' }],
      },
    });
    expect(wet.perDmt).toBe('3.60');
  });

  it('AC5 a missing assay is null, never 0, and the stage is not calculable', () => {
    const result = stagePenalty('provisional', schedule, lot({ As: '0.32', Sb: '0.1' }));
    expect(result.status).toBe('not_calculable');
    const hg = result.lines.find((l) => l.elements === 'Hg');
    expect(hg).toMatchObject({
      assay: null,
      steps: null,
      perUnit: null,
      amount: null,
      missing: ['Hg'],
      notCalculable: 'missing_assay',
    });
    expect(result.perDmt).toBeNull();
    expect(result.amount).toBeNull();
    // what can be calculated is still known (a value deducts it)
    expect(result.knownAmount).toBe('18000.00');
    expect(penaltyFigureText(result.amount)).toBe('Not calculable');
    // a missing weight leaves the per-dmt figure but not the amount
    const noWeight = stagePenalty('provisional', [asRow], { ...lot(story), ndwKg: null });
    expect(noWeight.lines[0]).toMatchObject({
      perUnit: '3.60',
      amount: null,
      notCalculable: 'missing_weight',
    });
    // contract totals: null when one source is not calculable, the applied total stays known
    const c = contractPenalties({ id: 'c1', currency: 'USD', penalties: schedule }, [
      lot({ As: '0.32', Sb: '0.1' }),
    ]);
    expect(c?.totals).toEqual({ provisional: null, final: null, applied: '18000.00' });
    expect(
      contractPenalties({ id: 'c1', currency: 'USD', penalties: [] }, [lot(story)])
    ).toBeNull();
  });

  it('applies item rows only to lots of that item, and ignores the rejection limit', () => {
    const itemRow = { ...sbRow, itemLineNo: 2 };
    const result = sourcePenalty([asRow, itemRow], lot({ As: '0.9' }));
    expect(result.provisional.lines.map((l) => l.elements)).toEqual(['As']);
    expect(result.provisional.perDmt).toBe('21.00');
  });
});
