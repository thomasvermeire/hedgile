import { describe, expect, it } from 'vitest';
import type { RunLine } from './lines';
import { contractValues, type RunPenalty } from './penalties';

const line = (over: Partial<RunLine>): RunLine => ({
  id: 'l',
  hedgingLineId: 'h',
  pricingLineId: 'p',
  contractId: 'c1',
  contractNumber: 'PC000001',
  itemId: 'i',
  lotId: 'lot1',
  lotNumber: 'PC000001/01/1/01',
  side: 'buy',
  lineKind: 'physical',
  metal: 'Nickel',
  referenceId: 'ref',
  quoteDay: '2019-01-02',
  deliveryDate: '2018-12-15',
  quantityKg: '1000',
  delivered: true,
  fixed: true,
  price: '12.5',
  closingPrice: '12.5',
  isReversal: false,
  storedStatus: 'KNOWN',
  ...over,
});

const penalty = (over: Partial<RunPenalty>): RunPenalty => ({
  contractId: 'c1',
  contractNumber: 'PC000001',
  sourceKind: 'lot',
  sourceId: 'lot1',
  sourceNumber: 'PC000001/01/1/01',
  stage: 'provisional',
  amount: '23000.00',
  complete: true,
  provisionalAmount: '23000.00',
  finalAmount: null,
  currency: 'USD',
  ...over,
});

describe('run values net of penalties', () => {
  it('AC6 the run values lots and contracts net of the penalty it applied (provisional until final)', () => {
    const lines = [
      line({}),
      line({ id: 'l2', metal: 'Cobalt', quantityKg: '100', price: '50' }),
      line({ id: 'l3', lotId: null, lotNumber: null, quantityKg: '400', price: '12.5' }),
      line({ id: 'x', contractId: 'c2', contractNumber: 'PC000002' }),
    ];
    const [provisional] = contractValues(lines, [penalty({})]);
    // gross: 1000 x 12.5 + 100 x 50 + 400 x 12.5 = 22,500
    expect(provisional).toMatchObject({
      contractNumber: 'PC000001',
      grossUsd: '22500.00',
      penaltyUsd: '23000.00',
      netUsd: '-500.00',
    });
    // the lot: its own lines only (17,500) less its penalty
    expect(provisional?.sources[0]).toMatchObject({
      stage: 'provisional',
      grossUsd: '17500.00',
      netUsd: '-5500.00',
    });
    const [final] = contractValues(lines, [
      penalty({ stage: 'final', amount: '12500.00', finalAmount: '12500.00' }),
    ]);
    expect(final).toMatchObject({ penaltyUsd: '12500.00', netUsd: '10000.00' });
    // a contract without penalties is not listed; another currency is not deducted from USD
    expect(contractValues(lines, [])).toEqual([]);
    expect(contractValues(lines, [penalty({ currency: 'EUR' })])[0]?.penaltyUsd).toBe('0.00');
  });
});
