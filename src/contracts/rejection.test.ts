import { describe, expect, it } from 'vitest';
import type { Penalty } from './penalties';
import { contractPenalties, sourcePenalty, type PenaltySource } from './penalty-engine';
import { rejectionDecisionInput, rejectionWarningText, type RejectionDecision } from './rejection';

/** As 0.20 % free, 3.00 per 0.10 % pro rata, rejection above 0.50 %; per dmt. */
const asRow: Penalty = {
  lineNo: 1,
  itemLineNo: null,
  elements: 'As',
  unit: 'pct',
  freeLimit: '0.2',
  step: '0.1',
  ratePerStep: '3',
  currency: 'USD',
  rateBasis: 'dmt',
  rejectionLimit: '0.5',
  proRata: true,
  cap: null,
};
/** Hg in ppm, rejection above 50 ppm. */
const hgRow: Penalty = {
  ...asRow,
  lineNo: 2,
  elements: 'Hg',
  unit: 'ppm',
  freeLimit: '10',
  step: '4',
  ratePerStep: '1',
  rejectionLimit: '50',
  proRata: false,
};

const assays = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([element, percentage]) => ({
    element,
    percentage,
    basis: 'NDW' as const,
  }));

/** A lot of 1,000 dmt. */
const lot = (
  id: string,
  pa: Record<string, string> | null,
  fa: Record<string, string> | null = null,
  decision: RejectionDecision | null = null
): PenaltySource => ({
  kind: 'lot',
  id,
  number: `PC000001/01/1/${id}`,
  contractId: 'c1',
  itemLineNo: 1,
  nwwKg: '1250000',
  ndwKg: '1000000',
  provisional: pa ? { stageCode: 'PA', analysisId: `${id}pa`, assays: assays(pa) } : null,
  final: fa ? { stageCode: 'FA', analysisId: `${id}fa`, assays: assays(fa) } : null,
  decision,
});

const decided = (
  decision: RejectionDecision['decision'],
  extraCosts: string | null = null
): RejectionDecision => ({
  decision,
  extraCosts,
  currency: 'USD',
  note: 'umpire confirmed',
  decidedBy: 'usr_1',
  decidedByName: 'Ann Buyer',
  postingDate: '2019-01-10',
  systemDate: '2019-01-10T09:00:00Z',
});

describe('rejection limit and decision (engine)', () => {
  it('AC1 an assay above the rejection limit warns on the applied stage: provisional until FA exists, then final', () => {
    // PA As 0.8 % > 0.5 %: warning from the provisional analysis
    const pa = sourcePenalty([asRow, hgRow], lot('01', { As: '0.8', Hg: '0.0012' }));
    expect(pa.rejectionWarning).toEqual({
      stage: 'provisional',
      stageCode: 'PA',
      lines: [{ lineNo: 1, elements: 'As', unit: 'pct', assay: '0.8', rejectionLimit: '0.5' }],
    });
    expect(
      rejectionWarningText(pa.rejectionWarning ?? { stage: 'final', stageCode: null, lines: [] })
    ).toBe('As 0.8 % is above its rejection limit of 0.5 %, by the provisional analysis (PA).');
    // FA below the limit: the final stage applies, so no warning any more
    const fa = sourcePenalty([asRow], lot('01', { As: '0.8' }, { As: '0.45' }));
    expect(fa.applied).toBe('final');
    expect(fa.rejectionWarning).toBeNull();
    // FA above the limit (Hg in ppm: 0.0060 % = 60 ppm > 50 ppm) warns on the final stage
    const ppm = sourcePenalty([asRow, hgRow], lot('01', { As: '0.3' }, { As: '0.3', Hg: '0.006' }));
    expect(ppm.rejectionWarning?.stage).toBe('final');
    expect(ppm.rejectionWarning?.lines.map((l) => [l.elements, l.assay])).toEqual([['Hg', '60']]);
    // exactly at the limit is within; no limit means no warning
    expect(sourcePenalty([asRow], lot('01', { As: '0.5' })).rejectionWarning).toBeNull();
    expect(
      sourcePenalty([{ ...asRow, rejectionLimit: null }], lot('01', { As: '0.9' })).rejectionWarning
    ).toBeNull();
    // the contract counts the lots and deliveries above a limit that have no decision yet
    const c = contractPenalties({ id: 'c1', currency: 'USD', penalties: [asRow] }, [
      lot('01', { As: '0.8' }),
      lot('02', { As: '0.3' }),
      lot('03', { As: '0.9' }, null, decided('accept')),
    ]);
    expect(c?.openRejections).toBe(1);
  });

  it('AC1 a delivery without lots shows the warning but never carries a decision', () => {
    const delivery: PenaltySource = {
      ...lot('d', { As: '0.8' }),
      kind: 'delivery',
      decision: decided('reject'),
    };
    const result = sourcePenalty([asRow], delivery);
    expect(result.rejectionWarning?.stage).toBe('provisional');
    expect(result.decision).toBeNull();
    expect(result.rejected).toBe(false);
  });

  it('AC3 accept: the penalty continues at the same rate above the rejection limit, and extra costs are added', () => {
    // As 0.8 %: (0.8 - 0.2) / 0.1 = 6 steps x 3.00 = 18.00 per dmt, also above the 0.5 % limit
    const accepted = sourcePenalty(
      [asRow],
      lot('01', { As: '0.8' }, null, decided('accept', '2500'))
    );
    expect(accepted.provisional.lines[0]).toMatchObject({
      steps: '6',
      perUnit: '18.00',
      amount: '18000.00',
      aboveRejection: true,
    });
    expect(accepted.appliedAmount).toBe('20500.00');
    const none = sourcePenalty([asRow], lot('01', { As: '0.8' }, null, decided('accept')));
    expect(none.appliedAmount).toBe('18000.00');
  });

  it('AC3 reject: the lot is marked rejected and is excluded from the penalty totals', () => {
    const c = contractPenalties({ id: 'c1', currency: 'USD', penalties: [asRow] }, [
      lot('01', { As: '0.8' }, null, decided('reject')),
      lot('02', { As: '0.3' }),
      lot('03', { As: '0.9' }, null, decided('accept', '100.50')),
    ]);
    const [rejected, ok, accepted] = c?.sources ?? [];
    expect(rejected).toMatchObject({ rejected: true, appliedAmount: '0.00' });
    // the rejected lot keeps its figures on display, but leaves every total
    expect(rejected?.provisional.amount).toBe('18000.00');
    expect(ok?.appliedAmount).toBe('3000.00');
    expect(accepted?.appliedAmount).toBe('21100.50');
    expect(c?.totals).toEqual({
      provisional: '24000.00',
      final: null,
      applied: '24100.50',
    });
    expect(c?.openRejections).toBe(0);
  });

  it('AC2 the decision input: reject or accept, an optional note, extra costs only with accept', () => {
    expect(
      rejectionDecisionInput.parse({ decision: 'accept', extraCosts: '1,250.5', note: ' ok ' })
    ).toMatchObject({ decision: 'accept', extraCosts: '1250.5', note: 'ok' });
    expect(
      rejectionDecisionInput.parse({ decision: 'reject', extraCosts: '', note: '' })
    ).toMatchObject({ decision: 'reject', extraCosts: null, note: null });
    expect(rejectionDecisionInput.safeParse({ decision: 'maybe' }).success).toBe(false);
    expect(rejectionDecisionInput.safeParse({ decision: 'reject', extraCosts: '10' }).success).toBe(
      false
    );
    expect(rejectionDecisionInput.safeParse({ decision: 'accept', extraCosts: '-1' }).success).toBe(
      false
    );
  });
});
