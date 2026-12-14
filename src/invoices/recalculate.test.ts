/**
 * Story 6b1d7e73 "Recalculate the invoice from its own inputs and flag arithmetic differences" (pure part).
 * The reference is the provisional invoice GLN-PI-2018-0412 as the confirm stores it (story 6b1d7e71).
 */
import { describe, expect, it } from 'vitest';
import { sourcePenalty, type PenaltySource } from '../contracts/penalty-engine';
import type { Penalty } from '../contracts/penalties';
import type { PrintedInvoice } from './invoices';
import {
  beyond,
  penaltyForInvoice,
  recalculateInvoice,
  type RecalcInput,
  type RecalcRow,
} from './recalculate';
import { amount } from '../units/decimal';

const glnPrinted = (): PrintedInvoice => ({
  pricingMonth: '2018-12',
  seller: 'Glencore International AG',
  billTo: 'Hedgile Limited',
  attention: null,
  material: 'Intermediate Product of Nickel Metallurgy',
  countryOfOrigin: 'New Caledonia',
  incoterm: 'FOB Port of Prony Bay, New Caledonia',
  contractReference: 'P118317',
  contractReferenceLabel: 'SALES CONTRACT NO',
  paymentReference: 'GLN-PI-2018-0412 / P118317',
  totalWmt: '1826.87200',
  moisturePct: '48.00',
  dmt: '949.97344',
  weightLines: [
    { containerType: 'HH containers', unit: 'WMT', wetWeight: '0.00000' },
    { containerType: 'QNVU/RNOU containers', unit: 'WMT', wetWeight: '1826.87200' },
  ],
  containedMetals: [
    { element: 'Ni', gradePct: '38.70', quantity: '367.63972', unit: 'MT' },
    { element: 'Co', gradePct: '2.50', quantity: '52358.32336', unit: 'lb' },
  ],
  priceLines: [
    {
      metal: 'Ni',
      priceUnit: '$/MT',
      unitPrice: '8015.00000',
      payablePct: '70.00',
      payableAmount: '2062642.65',
    },
    {
      metal: 'Co',
      priceUnit: '$/lb',
      unitPrice: '13.83458',
      payablePct: '46.00',
      payableAmount: '333203.49',
    },
  ],
  charges: [
    {
      code: 'SH',
      name: 'Shipping & Handling',
      unitBasis: '$/WMT',
      rate: '80.00000',
      amount: '-146149.76',
      onFinal: false,
    },
    {
      code: 'TC',
      name: 'Treatment Charge',
      unitBasis: '$/WMT',
      rate: '35.00000',
      amount: '-63940.52',
      onFinal: false,
    },
    {
      code: 'DC',
      name: 'Delivery costs',
      unitBasis: null,
      rate: null,
      amount: null,
      onFinal: true,
    },
  ],
});

const TOLERANCE = { amount: '0.01', quantityPct: '0.001' };

const gln = (over: Partial<RecalcInput> = {}, printed: PrintedInvoice = glnPrinted()) =>
  recalculateInvoice({
    kind: 'provisional',
    currency: 'USD',
    printed,
    total: '2185755.86',
    invoicedPct: '90',
    amountDue: '1967180.27',
    tolerance: TOLERANCE,
    ...over,
  });

const row = (rows: RecalcRow[], key: string): RecalcRow => {
  const r = rows.find((x) => x.key === key);
  if (!r) throw new Error(`no row ${key}`);
  return r;
};
const highlightedKeys = (rows: RecalcRow[]) => rows.filter((r) => r.highlighted).map((r) => r.key);

describe('recalculate the invoice from its own inputs (story 6b1d7e73)', () => {
  it('AC1 every derived figure (WMT, DMT, contained metal, payable amounts, charge amounts, total, provisional amount) is recalculated from the invoice’s own inputs', () => {
    const r = gln();
    expect(r.applies).toBe(true);
    expect(r.rows.map((x) => x.key)).toEqual([
      'wmt',
      'dmt',
      'contained:Ni',
      'contained:Co',
      'payable:Ni',
      'payable:Co',
      'charge:SH',
      'charge:TC',
      'charge:DC',
      'total',
      'provisional',
    ]);
    // each figure from its PRINTED upstream values, with the formula naming them
    expect(row(r.rows, 'dmt')).toMatchObject({
      formula: '1826.87200 WMT x (1 - 48.00 %)',
      dependsOn: ['wmt'],
    });
    expect(row(r.rows, 'payable:Co')).toMatchObject({
      formula: '52358.32336 lb x 13.83458 $/lb x 46.00 %',
      dependsOn: ['contained:Co'],
    });
    expect(row(r.rows, 'provisional').formula).toBe('2185755.86 x 90 %');
    // a change in one input moves the derived figure: H2O 50 % gives 913.43600 DMT
    const other = glnPrinted();
    other.moisturePct = '50.00';
    expect(row(gln({}, other).rows, 'dmt').recalculated).toBe('913.43600');
  });

  it('AC1 an invoice whose figures Hedgile computed from lots is not a printed invoice: nothing to recalculate', () => {
    const r = gln({ printed: null });
    expect(r.applies).toBe(false);
    expect(r.reason).toMatch(/^Not a printed invoice/);
    expect(r.rows).toEqual([]);
  });

  it('AC2 printed and recalculated are shown per line with the difference; beyond the tolerance is highlighted, exactly at it is a match', () => {
    const p = glnPrinted();
    const sh = p.charges[0];
    if (sh) sh.amount = '-146149.78'; // 0.02 off
    const r = gln({ total: '2185755.84', amountDue: '1967180.26' }, p);
    expect(row(r.rows, 'charge:SH')).toMatchObject({
      printed: '-146149.78',
      recalculated: '-146149.76',
      difference: '-0.02',
      status: 'difference',
      highlighted: true,
    });
    // the total follows the printed SH and is right by its own arithmetic: it follows a difference
    expect(row(r.rows, 'total')).toMatchObject({ difference: '0', status: 'affected' });
    // 0.01 is the tolerance: a 0.01 difference is a match
    const q = glnPrinted();
    const tc = q.charges[1];
    if (tc) tc.amount = '-63940.53';
    const within = gln({ total: '2185755.85', amountDue: '1967180.27' }, q);
    expect(row(within.rows, 'charge:TC')).toMatchObject({ difference: '-0.01', status: 'match' });
    // the tolerance comes from Settings: a tighter one highlights it
    const tight = gln(
      { total: '2185755.85', tolerance: { amount: '0.005', quantityPct: '0.001' } },
      q
    );
    expect(row(tight.rows, 'charge:TC').status).toBe('difference');
    // quantities are relative: 0.001 % of 949.97344 is 0.0094997344; exactly that is a match, 0.0095 beyond
    expect(beyond(amount('0.0094997344'), amount('949.97344'), 'quantity', TOLERANCE)).toBe(false);
    expect(beyond(amount('-0.0095'), amount('949.97344'), 'quantity', TOLERANCE)).toBe(true);
  });

  it('AC3 GLN-PI-2018-0412 recalculates to 949.97344 DMT, 367.63972 t Ni, 2,062,642.65, 333,203.49, (146,149.76), (63,940.52), 2,185,755.86 and 1,967,180.27 with no highlighted line', () => {
    const r = gln();
    const recalculated = Object.fromEntries(r.rows.map((x) => [x.key, x.recalculated]));
    expect(recalculated).toEqual({
      wmt: '1826.87200',
      dmt: '949.97344',
      'contained:Ni': '367.63972',
      'contained:Co': '52358.32336',
      'payable:Ni': '2062642.65',
      'payable:Co': '333203.49',
      'charge:SH': '-146149.76',
      'charge:TC': '-63940.52',
      'charge:DC': null,
      total: '2185755.86',
      provisional: '1967180.27',
    });
    expect(highlightedKeys(r.rows)).toEqual([]);
    expect(r.highlighted).toBe(0);
    // Delivery costs are settled on the final invoice: shown, not compared
    expect(row(r.rows, 'charge:DC')).toMatchObject({ status: 'later', printed: null });
  });

  it('AC4 Co in lb uses 2,204.62262 lb/t and the printed 52,358.32336 lb falls within tolerance', () => {
    const co = row(gln().rows, 'contained:Co');
    expect(co.formula).toBe('949.97344 DMT x 2.50 % x 2,204.62262 lb/t');
    // 949.97344 x 2.5 % = 23.749336 t x 2,204.62262 = 52,358.32335558... lb
    expect(co.recalculated).toBe('52358.32336');
    expect(co.status).toBe('match');
    // the story's 4-decimal figure 52,358.3234 against the printed .32336 is also within 0.001 %
    expect(beyond(amount('-0.00004'), amount('52358.3234'), 'quantity', TOLERANCE)).toBe(false);
  });

  it('AC5 a test invoice with one wrong amount highlights exactly that line and the totals that depend on it', () => {
    // the Ni payable amount is 100.00 too high and the vendor carried it into the total and amount due
    const p = glnPrinted();
    const ni = p.priceLines[0];
    if (ni) ni.payableAmount = '2062742.65';
    const carried = gln({ total: '2185855.86', amountDue: '1967270.27' }, p);
    expect(highlightedKeys(carried.rows)).toEqual(['payable:Ni', 'total', 'provisional']);
    expect(row(carried.rows, 'payable:Ni')).toMatchObject({
      status: 'difference',
      difference: '100',
    });
    expect(row(carried.rows, 'total').status).toBe('affected');
    expect(row(carried.rows, 'provisional').status).toBe('affected');
    expect(carried.differences).toBe(1);

    // the same typo with the right total printed: the total's own sum is now off, the amount due follows it
    const kept = gln({}, p);
    expect(highlightedKeys(kept.rows)).toEqual(['payable:Ni', 'total', 'provisional']);
    expect(row(kept.rows, 'total')).toMatchObject({ status: 'difference', difference: '-100' });

    // a wrong DMT highlights itself and everything calculated from it, not the WMT charges
    const d = glnPrinted();
    d.dmt = '949.07344';
    const dmt = gln({}, d);
    expect(highlightedKeys(dmt.rows)).toEqual([
      'dmt',
      'contained:Ni',
      'contained:Co',
      'payable:Ni',
      'payable:Co',
      'total',
      'provisional',
    ]);
    expect(row(dmt.rows, 'contained:Ni').status).toBe('difference');
  });

  describe('AC6 impurity penalties: a separate deduction line from the penalty engine', () => {
    const as: Penalty = {
      lineNo: 1,
      itemLineNo: null,
      elements: 'As',
      unit: 'pct',
      freeLimit: '0.20',
      step: '0.10',
      ratePerStep: '3.00',
      currency: 'USD',
      rateBasis: 'dmt',
      rejectionLimit: null,
      proRata: true,
      cap: null,
    };
    // the delivery's one lot: 949.97344 dmt, PA As 0.50 % (3 steps = 9.00 / dmt), FA As 0.40 % (6.00 / dmt)
    const lot: PenaltySource = {
      kind: 'lot',
      id: 'lot_1',
      number: 'PC000001/01/1/01',
      contractId: 'con_1',
      itemLineNo: 1,
      nwwKg: '1826872',
      ndwKg: '949973.44',
      provisional: {
        stageCode: 'PA',
        analysisId: 'an_pa',
        assays: [{ element: 'As', percentage: '0.50', basis: 'NDW' }],
      },
      final: {
        stageCode: 'FA',
        analysisId: 'an_fa',
        assays: [{ element: 'As', percentage: '0.40', basis: 'NDW' }],
      },
    };
    const otherDelivery: PenaltySource = { ...lot, id: 'lot_9', number: 'PC000001/01/2/01' };
    const result = {
      contractId: 'con_1',
      currency: 'USD',
      sources: [sourcePenalty([as], lot), sourcePenalty([as], otherDelivery)],
      totals: { provisional: null, final: null, applied: '0.00' },
      openRejections: 0,
    };
    const delivery = { deliveryId: 'del_1', deliveryNumber: 'PC000001/01/1' };

    it('AC6 the provisional invoice takes the provisional amount of the penalty engine, the final invoice the final amount, as a separate deduction line', () => {
      const provisional = penaltyForInvoice(result, { kind: 'provisional', ...delivery });
      const final = penaltyForInvoice(result, { kind: 'final', ...delivery });
      // 949.97344 x 9.00 = 8,549.76; 949.97344 x 6.00 = 5,699.84 (the other delivery's lot is not counted)
      expect(provisional).toEqual({ stage: 'provisional', amount: '8549.76', reason: null });
      expect(final).toEqual({ stage: 'final', amount: '5699.84', reason: null });

      // the vendor printed the penalty as a deduction: it is compared and the total includes it
      const p = glnPrinted();
      p.charges.push({
        code: 'PEN',
        name: 'Impurity penalties',
        unitBasis: null,
        rate: null,
        amount: '-8549.76',
        onFinal: false,
      });
      const prov = gln({ penalty: provisional, total: '2177206.10', amountDue: '1959485.49' }, p);
      expect(prov.penaltyStage).toBe('provisional');
      expect(row(prov.rows, 'penalty')).toMatchObject({
        label: 'Impurity penalties (provisional)',
        group: 'charges',
        printed: '-8549.76',
        recalculated: '-8549.76',
        status: 'match',
      });
      expect(prov.rows.some((x) => x.key === 'charge:PEN')).toBe(false);
      expect(row(prov.rows, 'total')).toMatchObject({
        recalculated: '2177206.10',
        status: 'match',
      });
      expect(highlightedKeys(prov.rows)).toEqual([]);

      // a final invoice uses the final amount; no provisional-amount line
      const fin = gln({ kind: 'final', penalty: final, total: '2180056.02', amountDue: '0' });
      expect(fin.penaltyStage).toBe('final');
      expect(row(fin.rows, 'penalty')).toMatchObject({
        label: 'Impurity penalties (final)',
        printed: '0.00',
        recalculated: '-5699.84',
        status: 'difference',
        note: 'The invoice prints no penalty deduction',
      });
      // not printed: the total deducts the engine's amount, so the vendor's total is right only with it
      expect(row(fin.rows, 'total')).toMatchObject({ recalculated: '2180056.02' });
      expect(fin.rows.some((x) => x.key === 'provisional')).toBe(false);
    });

    it('AC6 without an analysis of the stage the penalty line is not calculable, and a contract without a schedule has no penalty line', () => {
      const noFinal = penaltyForInvoice(
        { ...result, sources: [sourcePenalty([as], { ...lot, final: null })] },
        { kind: 'final', ...delivery }
      );
      expect(noFinal).toMatchObject({ stage: 'final', amount: null });
      expect(noFinal.reason).toMatch(/final \(FA\) analysis/);
      const r = gln({ kind: 'final', penalty: noFinal });
      expect(row(r.rows, 'penalty').status).toBe('not_calculable');
      expect(row(r.rows, 'total').status).toBe('not_calculable');
      expect(gln().rows.some((x) => x.key === 'penalty')).toBe(false);
    });
  });
});
